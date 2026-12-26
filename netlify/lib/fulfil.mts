import { db } from "./http.mts";
import { logEvent, settle, type OrderRow, type TokenRow } from "./payments.mts";
import { findProduct, shopKey, stripe } from "./shop.mts";
import { receipt, sendEmail } from "./email.mts";
import { paystackSecret, verifyTransaction, type PaystackTx } from "./paystack.mts";
import { accountOf, isSupplied, settleDisco, supplyOf } from "./disco.mts";
import { announce, spokenAmount } from "./soundbox.mts";

/*
 * Turns a paid Stripe Checkout Session or Paystack transaction into a fulfilled order.
 * Called by the signed webhooks and, as a fallback, by the return pages and a two-minute job
 * after asking the provider directly.
 *
 * Every step is idempotent: the order moves to "paid" with one conditional UPDATE,
 * and only the caller that wins that UPDATE decrements stock, issues units, sends
 * the receipt and queues the soundbox announcement.
 */

const STAFF_EMAIL = "info@enapoint.com";

type Session = Record<string, any>;
export type Outcome = "fulfilled" | "already-paid" | "processing" | "failed" | "expired" | "ignored" | "unknown-order" | "mismatch";

const money = (minor: number, currency: string) =>
  (minor / 100).toLocaleString("en-US", { style: "currency", currency, currencyDisplay: currency === "NGN" ? "narrowSymbol" : "symbol", maximumFractionDigits: 2 });

function customer(session: Session) {
  const d = session.customer_details || {};
  const ship = session.collected_information?.shipping_details || session.shipping_details || null;
  return {
    name: String(ship?.name || d.name || "").slice(0, 200),
    email: String(d.email || session.customer_email || "").slice(0, 200),
    phone: String(d.phone || "").slice(0, 40),
    shipping: ship ? { name: ship.name ?? "", address: ship.address ?? null } : null,
  };
}

async function findOrder(session: Session) {
  const ref = String(session.client_reference_id || session.metadata?.reference || "").slice(0, 40);
  if (!ref) return null;
  const [order] = await db().sql<OrderRow>`SELECT * FROM orders WHERE reference = ${ref} LIMIT 1`;
  return order ?? null;
}

const addressLine = (a: any) => (a ? [a.line1, a.line2, a.city, a.state, a.postal_code, a.country].filter(Boolean).join(", ") : "");

export async function markSession(session: Session, status: "failed" | "expired") {
  const order = await findOrder(session);
  if (!order) return "unknown-order" as Outcome;
  await db().sql`UPDATE orders SET status = ${status} WHERE id = ${order.id} AND status IN ('pending', 'processing')`;
  await logEvent(order, "stripe", `session-${status}`, { session: session.id });
  return status as Outcome;
}

export async function fulfilSession(session: Session, via: string): Promise<Outcome> {
  const sql = db().sql;
  const order = await findOrder(session);
  if (!order) {
    await logEvent(null, "stripe", "unknown-session", { session: session.id, reference: session.client_reference_id ?? null });
    return "unknown-order";
  }
  if (order.provider !== "stripe" || (order.stripe_session_id && order.stripe_session_id !== session.id)) {
    await logEvent(order, "stripe", "session-mismatch", { session: session.id });
    return "mismatch";
  }
  const charge = (order.metadata?.charge ?? {}) as { currency?: string; amountMinor?: number };
  const currency = String(session.currency || "").toUpperCase();
  if (Number(session.amount_total) !== Number(charge.amountMinor) || currency !== charge.currency) {
    if (session.payment_status === "paid") await tellMismatch(order, "Stripe", money(Number(charge.amountMinor), charge.currency || "USD"), money(Number(session.amount_total), currency || "USD"));
    await logEvent(order, "stripe", "amount-mismatch", { expected: charge, received: { amount: session.amount_total, currency } });
    return "mismatch";
  }
  if (order.status === "paid") return "already-paid";

  const paid = session.payment_status === "paid" || session.payment_status === "no_payment_required";
  if (!paid) {
    // Completed but the money hasn't cleared yet (bank debits etc.): wait for async_payment_succeeded.
    if (session.status === "complete") {
      await sql`UPDATE orders SET status = 'processing' WHERE id = ${order.id} AND status = 'pending'`;
      return "processing";
    }
    return "ignored";
  }

  const paymentRef = String(session.payment_intent?.id ?? session.payment_intent ?? session.id);
  return complete(order, {
    provider: "stripe", via, paymentRef, who: customer(session), amountMinor: Number(charge.amountMinor), currency,
    details: { stripe: { session: session.id, paymentIntent: paymentRef, via } }, log: { via, session: session.id },
  });
}

/** Settles an order from a transaction read back from Paystack's API (never from the browser). */
export async function fulfilPaystack(order: OrderRow, tx: PaystackTx, via: string): Promise<Outcome> {
  if (tx.status !== "success") return "ignored";
  const currency = String(tx.currency || "").toUpperCase();
  if (order.provider !== "paystack" || (tx.reference && tx.reference !== order.reference)) {
    await logEvent(order, "paystack", "transaction-mismatch", { id: tx.id });
    return "mismatch";
  }
  if (Number(tx.amount) !== Number(order.amount_kobo) || currency !== "NGN" || (order.currency ?? "NGN") !== "NGN") {
    await tellMismatch(order, "Paystack", money(order.amount_kobo, "NGN"), money(Number(tx.amount), currency || "NGN"));
    await logEvent(order, "paystack", "amount-mismatch", { expected: order.amount_kobo, received: tx.amount, currency });
    return "mismatch";
  }
  if (["failed", "expired"].includes(order.status)) {
    // Money arrived for an order we had closed: keep it visible so staff can deliver or return it.
    await logEvent(order, "paystack", "paid-after-close", { id: tx.id, status: order.status });
  }
  const saved = (order.metadata?.customer ?? {}) as { name?: string; shipping?: Customer["shipping"] };
  return complete(order, {
    provider: "paystack", via, paymentRef: String(tx.id), amountMinor: Number(tx.amount), currency,
    who: { name: saved.name ?? "", email: order.email, phone: order.phone, shipping: saved.shipping ?? null },
    details: { paystack: { id: tx.id, channel: tx.channel, paidAt: tx.paid_at, via } }, log: { via, id: tx.id, channel: tx.channel },
  });
}

/** Money came in that doesn't match the order, so nothing is supplied. Staff are told until an email really goes out, then no more. */
async function tellMismatch(order: OrderRow, provider: string, expected: string, received: string) {
  const [told] = await db().sql`SELECT 1 FROM payment_events WHERE order_id = ${order.id} AND event = 'mismatch-told' LIMIT 1`;
  if (told) return;
  const title = "A payment doesn't match its order";
  const { html, text } = receipt(title, [["Order", order.reference], ["Order total", expected], ["Received", received], ["Customer", order.email]],
    [`Nothing was delivered. Open the payment in ${provider}, then return the money or contact the customer.`]);
  if (await sendEmail(STAFF_EMAIL, `${title}: ${order.reference}`, html, text)) await logEvent(order, provider.toLowerCase(), "mismatch-told", {});
}

/**
 * Asks the provider about an order nobody has told us was paid. Paystack reports "abandoned" while the customer is
 * still on its page and "failed" after a declined card, and either can still turn into a success on the same
 * reference, so neither closes the order: a late payment must always find it open. Returns true for a declined payment.
 */
export async function askProvider(order: OrderRow, via: string): Promise<boolean> {
  const problem = (e: unknown) => console.error(`${via} fulfil failed:`, e instanceof Error ? e.message : e);
  if (!["pending", "processing"].includes(order.status)) return false;
  if (order.provider === "stripe" && order.stripe_session_id && shopKey()) {
    const { ok, data } = await stripe(`checkout/sessions/${encodeURIComponent(order.stripe_session_id)}`);
    if (ok && data.payment_status === "paid") await fulfilSession(data, via).catch(problem);
    else if (ok && data.status === "expired") await db().sql`UPDATE orders SET status = 'expired' WHERE id = ${order.id} AND status = 'pending'`;
  } else if (order.provider === "paystack" && paystackSecret()) {
    const tx = await verifyTransaction(order.reference);
    if (tx?.status === "success") await fulfilPaystack(order, tx, via).catch(problem);
    else return tx?.status === "failed" || tx?.status === "reversed";
  }
  return false;
}

/**
 * Finds payments nobody told us about: the customer closed the page and the provider's webhook never came, or was
 * refused. Each unpaid order is asked about for three days, often at first and then less and less.
 */
export async function findMissedPayments(): Promise<number> {
  const orders = await db().sql<OrderRow>`
    UPDATE orders SET metadata = jsonb_set(metadata, '{askedAt}', to_jsonb(now()))
    WHERE id IN (
      SELECT o.id FROM orders o
      WHERE o.status IN ('pending', 'processing') AND o.provider IN ('paystack', 'stripe') AND o.authorization_url IS NOT NULL
        AND o.created_at BETWEEN now() - interval '3 days' AND now() - interval '3 minutes'
        AND COALESCE((o.metadata->>'askedAt')::timestamptz, o.created_at) < now() - LEAST(GREATEST(interval '90 seconds', (now() - o.created_at) / 5), interval '3 hours')
        AND NOT EXISTS (SELECT 1 FROM payment_events e WHERE e.order_id = o.id AND e.event = 'mismatch-told')
      ORDER BY COALESCE((o.metadata->>'askedAt')::timestamptz, o.created_at) LIMIT 50)
    RETURNING *`;
  await Promise.allSettled(orders.map((o) => askProvider(o, "sweep")));
  return orders.length;
}

type Customer = ReturnType<typeof customer>;
type Payment = {
  provider: "stripe" | "paystack"; via: string; paymentRef: string; who: Customer; amountMinor: number; currency: string;
  details: Record<string, unknown>; log: Record<string, unknown>;
};

async function complete(order: OrderRow, payment: Payment): Promise<Outcome> {
  const sql = db().sql;
  const { provider, paymentRef, who, amountMinor, currency, log } = payment;
  const details = { customer: who, ...payment.details };
  let won = false;

  if (isSupplied(order)) {
    won = await settleDisco(order, details, paymentRef, log);
  } else if (order.purpose === "meter-topup") {
    won = await settle(order, provider, log, paymentRef);
    if (won) await sql`UPDATE orders SET metadata = metadata || ${JSON.stringify(details)}::jsonb WHERE id = ${order.id}`;
  } else {
    const [row] = await sql<OrderRow>`
      UPDATE orders SET status = 'paid', paid_at = now(), provider_ref = ${paymentRef},
        email = COALESCE(NULLIF(${who.email}, ''), email), phone = COALESCE(NULLIF(${who.phone}, ''), phone),
        metadata = metadata || ${JSON.stringify(details)}::jsonb
      WHERE id = ${order.id} AND status IN ('pending', 'processing')
      RETURNING *`;
    won = Boolean(row);
    if (won) await logEvent(order, provider, "settled", log);
  }
  if (!won) return "already-paid";

  const meta = order.metadata ?? {};

  if (isSupplied(order)) {
    // What was bought has its own email. This one is for when it hasn't come yet.
    const [now] = await sql<OrderRow>`SELECT * FROM orders WHERE id = ${order.id}`;
    const s = supplyOf(now), bill = Boolean(s.kind);
    if (s.state !== "delivered") {
      const { html, text } = receipt("We have your payment", [
        ["Reference", order.reference], [bill ? "For" : "Meter", accountOf(order) || order.email], [bill ? "Service" : "Disco", s.name], ["Paid", money(amountMinor, currency)],
      ], [bill ? `${s.name} hasn't confirmed it yet. We email you as soon as it does. You don't need to pay again.`
        : "Your token isn't ready yet. We email it as soon as the electricity company sends it. You don't need to pay again."]);
      await sendEmail(order.email, `Payment received ${order.reference}`, html, text);
    }
    await announce(order.id, {
      // Said out loud in the office, so a customer's phone number stays out of it.
      text: `Payment received. ${spokenAmount(amountMinor, currency)} for ${bill ? s.name : `meter ${order.meter_number}`}.`,
      kind: bill ? "bill" : "disco-token", amount: amountMinor / 100, currency, amountMinor, meter: order.meter_number || null, product: bill ? s.name : null, quantity: null, reference: order.reference,
    });
    return "fulfilled";
  }

  if (order.purpose === "meter-topup") {
    const [token] = await sql<TokenRow>`SELECT * FROM vend_tokens WHERE order_id = ${order.id} LIMIT 1`;
    const naira = order.amount_kobo / 100;
    const { html, text } = receipt("Your electricity top-up is paid", [
      ["Reference", order.reference],
      ["Meter", order.meter_number],
      ["Top-up", `₦${naira.toLocaleString("en-NG")}`],
      ["Charged", money(amountMinor, currency)],
      ["Service charge", `₦${(order.service_charge_kobo / 100).toLocaleString("en-NG")}`],
      ["Units", `${(order.units_kwh_milli / 1000).toFixed(1)} kWh`],
    ], [
      token?.status === "delivered"
        ? "The units have been sent to your meter."
        : "Your payment is safe, but the units haven't reached your meter yet. Our team will credit it. If you need help, email info@enapoint.com with the reference above.",
      "Units that were delivered can't be refunded. If we can't deliver yours, you get your money back.",
    ]);
    await sendEmail(who.email || order.email, `ENA top-up receipt ${order.reference}`, html, text);
    await announce(order.id, {
      text: `Payment received. ${spokenAmount(amountMinor, currency)} for meter ${order.meter_number}.`,
      kind: "meter-topup", amount: amountMinor / 100, currency, amountMinor, meter: order.meter_number, product: null, quantity: null, reference: order.reference,
    });
    return "fulfilled";
  }

  // Shop order: take the units out of stock, then send the receipt.
  const product = findProduct(String(meta.product || ""));
  const quantity = Number(meta.quantity) || 1;
  if (product?.sku) {
    const [stock] = await sql<{ quantity: number }>`SELECT quantity FROM stock_items WHERE sku = ${product.sku}`;
    await sql`UPDATE stock_items SET quantity = GREATEST(quantity - ${quantity}, 0), updated_at = now() WHERE sku = ${product.sku}`;
    if (!stock || stock.quantity < quantity) {
      await logEvent(order, provider, "oversold", { sku: product.sku, onHand: stock?.quantity ?? null, ordered: quantity });
    }
  }
  const name = product?.name || String(meta.productName || "ENA product");
  const { html, text } = receipt("Thank you for your order", [
    ["Order reference", order.reference],
    ["Item", `${quantity} × ${name}`],
    ["Paid", money(amountMinor, currency)],
    ["Name", who.name],
    ["Phone", who.phone],
    ["Deliver to", addressLine(who.shipping?.address)],
  ], [
    "Prices include Nigerian VAT. Delivery is paid by you and quoted separately: our team will contact you with the delivery price before dispatch.",
    "Delivery takes about 1 week within West Africa and about 2 weeks outside West Africa, including Europe. Lithium batteries are delivered within West Africa only.",
    "No refunds. Faulty items are replaced.",
  ]);
  await sendEmail(who.email || order.email, `ENA order ${order.reference}`, html, text);
  await announce(order.id, {
    text: `Payment received. ${spokenAmount(amountMinor, currency)} for ${quantity} ${name}.`,
    kind: "shop", amount: amountMinor / 100, currency, amountMinor, meter: null, product: name, quantity, reference: order.reference,
  });
  return "fulfilled";
}
