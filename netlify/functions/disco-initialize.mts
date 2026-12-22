import type { Config } from "@netlify/functions";
import { canSupply, discoEnabled, discoFee, findDisco, MAX_DISCO_NAIRA, MIN_DISCO_NAIRA, type Supply } from "../lib/disco.mts";
import { maskName } from "../lib/holder.mts";
import { db, fail, isEmail, json, readBody, reference, text } from "../lib/http.mts";
import { logEvent, normaliseMeter, type OrderRow } from "../lib/payments.mts";
import { initialize } from "../lib/paystack.mts";
import { lookupMeter, vtpassLive } from "../lib/vtpass.mts";

// Opens the Paystack page for a Disco token. The meter and our supply are checked again
// here, so a payment page never opens for a token we already know we can't buy.
export default async (req: Request) => {
  const body = await readBody(req);
  const disco = findDisco(body?.disco);
  if (!discoEnabled() || !disco) return fail("We can't sell tokens for that company yet.", 503);
  const email = text(body?.email, 200);
  const phone = text(body?.phone, 40).replace(/[^\d+]/g, "");
  const meterNumber = normaliseMeter(body?.meterNumber);
  const naira = Number(body?.amountNaira);
  const type = body?.type === "postpaid" ? "postpaid" : "prepaid";
  if (!/^\d{6,20}$/.test(meterNumber)) return fail("The meter number should be 6 to 20 digits.");
  if (!isEmail(email)) return fail("Please enter a valid email address for your receipt.");
  if (phone.length < 10) return fail("Please enter your phone number. The electricity company asks for it.");
  if (!Number.isInteger(naira) || naira < MIN_DISCO_NAIRA || naira > MAX_DISCO_NAIRA) {
    return fail(`Enter an amount between ₦${MIN_DISCO_NAIRA.toLocaleString("en-NG")} and ₦${MAX_DISCO_NAIRA.toLocaleString("en-NG")}.`);
  }
  const [holder, supplied] = await Promise.all([lookupMeter(disco.id, meterNumber, type), canSupply(naira)]);
  if (!holder || holder === "unavailable" || naira < holder.minNaira || !supplied) {
    return fail("We couldn't confirm this purchase with the electricity company, so we haven't taken a payment. Please check the details and try again.", 409);
  }

  const sql = db().sql;
  const ref = reference("ENA", 10);
  const fee = discoFee()!;
  const supply: Supply = { id: disco.id, name: disco.name, type, holder: maskName(holder.name) };
  const [order] = await sql<OrderRow>`
    INSERT INTO orders (reference, email, phone, meter_number, purpose, amount_kobo, service_charge_kobo, units_kwh_milli, provider, metadata)
    VALUES (${ref}, ${email}, ${phone}, ${meterNumber}, 'disco-token', ${(naira + fee) * 100}, ${fee * 100}, 0, 'paystack',
            ${JSON.stringify({ disco: supply, live: vtpassLive() })}::jsonb)
    RETURNING *`;
  const page = await initialize({
    email, amountKobo: order.amount_kobo, reference: ref,
    callbackUrl: `${new URL(req.url).origin}/pay/return.html?reference=${encodeURIComponent(ref)}`,
    metadata: { meterNumber, purpose: "disco-token", disco: disco.id },
  });
  if (!page.url) {
    await sql`UPDATE orders SET status = 'failed' WHERE id = ${order.id}`;
    await logEvent(order, "paystack", "initialize-failed", { httpStatus: page.status, message: page.message });
    return fail("We couldn't reach the payment provider just now. Please try again in a moment.", 502);
  }
  await sql`UPDATE orders SET authorization_url = ${page.url} WHERE id = ${order.id}`;
  await logEvent(order, "paystack", "initialized", { amountKobo: order.amount_kobo });
  return json({ reference: ref, authorizationUrl: page.url }, 201);
};

export const config: Config = {
  path: "/api/disco/initialize",
  method: "POST",
  rateLimit: { windowSize: 60, windowLimit: 10, aggregateBy: ["ip", "domain"] },
};
