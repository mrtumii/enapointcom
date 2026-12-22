import type { Config } from "@netlify/functions";
import { db, fail, isEmail, json, readBody, reference, text } from "../lib/http.mts";
import { MAX_NAIRA, MIN_NAIRA, TOPUP_AMOUNTS, logEvent, normaliseMeter, paystackSecret, price, topupBlock, topupProvider, type OrderRow } from "../lib/payments.mts";
import { NGN_PER_USD, createSession, type Currency } from "../lib/shop.mts";

export default async (req: Request) => {
  const body = await readBody(req);
  if (!body) return fail("Please fill in the form and try again.");

  const email = text(body.email, 200);
  const phone = text(body.phone, 40);
  const meterNumber = normaliseMeter(body.meterNumber);
  const amountNaira = Number(body.amountNaira);
  if (!/^\d{6,20}$/.test(meterNumber)) return fail("The meter number should be 6 to 20 digits.");
  if (!isEmail(email)) return fail("Please enter a valid email address for your receipt.");
  if (!Number.isFinite(amountNaira) || amountNaira < MIN_NAIRA || amountNaira > MAX_NAIRA) {
    return fail(`Enter an amount between ₦${MIN_NAIRA.toLocaleString("en-NG")} and ₦${MAX_NAIRA.toLocaleString("en-NG")}.`);
  }

  const via = topupProvider();
  if (via === "none") return fail("Online top-ups aren't switched on for this site yet. Please try again later or email info@enapoint.com.", 503);
  if (via === "stripe" && !TOPUP_AMOUNTS.includes(amountNaira)) {
    return fail(`Choose one of the top-up amounts: ${TOPUP_AMOUNTS.map((n) => "₦" + n.toLocaleString("en-NG")).join(", ")}.`);
  }

  const sql = db().sql;
  const [meter] = await sql<{ status: string; tariff_kobo_per_kwh: number; acrel_meter_sn: string | null; acrel_gateway_sn: string | null }>`
    SELECT status, tariff_kobo_per_kwh, acrel_meter_sn, acrel_gateway_sn FROM meters WHERE meter_number = ${meterNumber} LIMIT 1`;
  if (!meter) return fail("We couldn't find that meter. Please register it first at enapoint.com/register.", 404);
  const blocked = await topupBlock(meterNumber, meter);
  if (blocked) return fail(blocked, 409);

  const quote = price(Math.round(amountNaira * 100), meter.tariff_kobo_per_kwh);
  const ref = reference("ENA", 10);
  const [order] = await sql<OrderRow>`
    INSERT INTO orders (reference, email, phone, meter_number, purpose, amount_kobo, service_charge_kobo, units_kwh_milli, provider, metadata)
    VALUES (${ref}, ${email}, ${phone}, ${meterNumber}, 'meter-topup', ${quote.amountKobo}, ${quote.serviceChargeKobo},
            ${quote.unitsKwhMilli}, ${via}, ${JSON.stringify({ tariffKoboPerKwh: quote.tariffKoboPerKwh })}::jsonb)
    RETURNING *`;

  let authorizationUrl = `/pay/confirm.html?reference=${encodeURIComponent(ref)}`;
  if (via === "stripe") {
    const origin = new URL(req.url).origin;
    const build = (currency: Currency) => new URLSearchParams({
      mode: "payment",
      client_reference_id: ref,
      customer_email: email,
      success_url: `${origin}/pay/return.html?reference=${encodeURIComponent(ref)}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/meter#topup`,
      "phone_number_collection[enabled]": phone ? "false" : "true",
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": currency.toLowerCase(),
      "line_items[0][price_data][unit_amount]": String(currency === "NGN" ? quote.amountKobo : Math.round((amountNaira * 100) / NGN_PER_USD)),
      "line_items[0][price_data][product_data][name]": `Electricity top-up ₦${amountNaira.toLocaleString("en-NG")}`,
      "line_items[0][price_data][product_data][description]": `Prepaid units for meter ${meterNumber}. Includes a 1% service charge.`,
      "custom_text[submit][message]": "Units are sent to your meter once the payment clears, and a receipt is emailed to you. Top-ups are not refundable.",
      "metadata[kind]": "meter-topup",
      "metadata[reference]": ref,
      "metadata[meter_number]": meterNumber,
      "metadata[email]": email,
      "metadata[phone]": phone,
      "metadata[amount_ngn]": String(amountNaira),
      "payment_intent_data[description]": `ENA meter top-up ${ref}`,
      "payment_intent_data[metadata][reference]": ref,
      "payment_intent_data[metadata][meter_number]": meterNumber,
    });
    const session = await createSession(build, "NGN");
    if (!session.ok || !session.data?.url) {
      await sql`UPDATE orders SET status = 'failed' WHERE id = ${order.id}`;
      await logEvent(order, "stripe", "initialize-failed", { httpStatus: session.status, code: session.data?.error?.code ?? "", message: session.data?.error?.message ?? "" });
      return fail("We couldn't open the payment page just now. Please try again in a moment.", 502);
    }
    const charge = { currency: session.currency, amountMinor: Number(session.data.amount_total) };
    await sql`
      UPDATE orders SET stripe_session_id = ${session.data.id}, provider_ref = ${session.data.id},
        metadata = metadata || ${JSON.stringify({ charge, ngnFallback: session.fellBack })}::jsonb
      WHERE id = ${order.id}`;
    if (session.fellBack) await logEvent(order, "stripe", "ngn-rejected-charged-usd", charge);
    authorizationUrl = session.data.url;
  } else if (via === "paystack") {
    const origin = new URL(req.url).origin;
    const res = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { authorization: `Bearer ${paystackSecret()}`, "content-type": "application/json" },
      body: JSON.stringify({
        email, amount: quote.amountKobo, currency: "NGN", reference: ref,
        callback_url: `${origin}/pay/return.html?reference=${encodeURIComponent(ref)}`,
        metadata: { meterNumber, phone, purpose: "meter-topup" },
      }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => null) : null;
    if (!res?.ok || !data?.status || !data.data?.authorization_url) {
      await sql`UPDATE orders SET status = 'failed' WHERE id = ${order.id}`;
      await logEvent(order, "paystack", "initialize-failed", { httpStatus: res?.status ?? 0, message: data?.message ?? "" });
      return fail("We couldn't reach the payment provider just now. Please try again in a moment.", 502);
    }
    authorizationUrl = data.data.authorization_url;
  }

  await sql`UPDATE orders SET authorization_url = ${authorizationUrl} WHERE id = ${order.id}`;
  await logEvent(order, via, "initialized", { amountKobo: quote.amountKobo });
  return json({ reference: ref, authorizationUrl, provider: via, ...quote }, 201);
};

export const config: Config = { path: ["/api/payments/initialize", "/api/v1/payments/initialize"], method: "POST" };
