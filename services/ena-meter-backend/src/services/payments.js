// Top-up checkout with Paystack (NGN) or Stripe (USD), and webhook verification.
import crypto from 'node:crypto';
import { quoteKwh } from './billing.js';

export function newReference() {
  return `ENA-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** Paystack signs the raw body with HMAC-SHA512 of your secret key (header x-paystack-signature). */
export function verifyPaystackSignature(rawBody, signature, secret) {
  if (!signature || !secret) return false;
  const expected = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
  return safeEqual(expected, signature);
}

/** Stripe-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "t.body">. */
export function verifyStripeSignature(rawBody, header, secret, toleranceSec = 300, now = Date.now()) {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(',').map((kv) => kv.split('=').map((s) => s.trim())));
  const t = Number(parts.t);
  if (!t || Math.abs(now / 1000 - t) > toleranceSec) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  const sigs = header.split(',').filter((kv) => kv.trim().startsWith('v1=')).map((kv) => kv.trim().slice(3));
  return sigs.some((s) => safeEqual(expected, s));
}

export class PaymentService {
  constructor({ repo, config, fetchImpl = fetch }) {
    this.repo = repo;
    this.cfg = config.payments;
    this.fetch = fetchImpl;
  }

  /** Create a pending top-up and a checkout link. */
  async createTopup({ meter, amount, email, phone }) {
    const amt = Math.round(Number(amount) * 100) / 100;
    const kwh = quoteKwh(amt, meter.tariff_per_kwh);
    const provider = meter.currency === 'NGN' ? 'paystack' : 'stripe';
    const reference = newReference();
    await this.repo.createPayment({ reference, provider, meter_id: meter.id, amount: amt, currency: meter.currency, kwh, email, phone });

    let checkoutUrl = null;
    if (provider === 'paystack' && this.cfg.paystackSecret) checkoutUrl = await this.#paystackInit({ reference, amt, email, meter });
    if (provider === 'stripe' && this.cfg.stripeSecret) checkoutUrl = await this.#stripeSession({ reference, amt, email, meter, kwh });
    if (checkoutUrl) await this.repo.setPaymentCheckout(reference, checkoutUrl);
    return { reference, provider, amount: amt, currency: meter.currency, kwh, checkoutUrl };
  }

  async #paystackInit({ reference, amt, email, meter }) {
    const res = await this.fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.cfg.paystackSecret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email, amount: Math.round(amt * 100), currency: 'NGN', reference,
        callback_url: this.cfg.callbackUrl || undefined,
        metadata: { meter_no: meter.meter_no, display_number: meter.display_number },
      }),
    });
    const data = await res.json();
    if (!data.status) throw new Error(`Paystack: ${data.message}`);
    return data.data.authorization_url;
  }

  async #stripeSession({ reference, amt, email, meter, kwh }) {
    const form = new URLSearchParams({
      mode: 'payment',
      client_reference_id: reference,
      'metadata[reference]': reference,
      'metadata[meter_no]': meter.meter_no,
      success_url: this.cfg.callbackUrl || 'https://www.enapoint.com/meter',
      cancel_url: this.cfg.callbackUrl || 'https://www.enapoint.com/meter',
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': meter.currency.toLowerCase(),
      'line_items[0][price_data][unit_amount]': String(Math.round(amt * 100)),
      'line_items[0][price_data][product_data][name]': `Electricity units: ${kwh} kWh for meter ${meter.display_number || meter.meter_no}`,
    });
    if (email) form.set('customer_email', email);
    const res = await this.fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.cfg.stripeSecret}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    const data = await res.json();
    if (data.error) throw new Error(`Stripe: ${data.error.message}`);
    return data.url;
  }

  /** Returns {reference, amount, currency} for a successful payment event, or null. */
  parsePaystackEvent(evt) {
    if (evt?.event !== 'charge.success') return null;
    const d = evt.data || {};
    return { reference: d.reference, amount: Number(d.amount) / 100, currency: d.currency };
  }

  parseStripeEvent(evt) {
    if (evt?.type !== 'checkout.session.completed') return null;
    const s = evt.data?.object || {};
    if (s.payment_status && s.payment_status !== 'paid') return null;
    return { reference: s.client_reference_id || s.metadata?.reference, amount: Number(s.amount_total) / 100, currency: String(s.currency || '').toUpperCase() };
  }
}
