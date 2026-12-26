import type { Config } from "@netlify/functions";
import { canSupply, discoEnabled, discoFee, findDisco, MAX_DISCO_NAIRA, MIN_DISCO_NAIRA } from "../lib/disco.mts";
import { maskName } from "../lib/holder.mts";
import { db, fail, json, readBody, text } from "../lib/http.mts";
import { quoteSaving } from "../lib/invites.mts";
import { MAX_NAIRA, MIN_NAIRA, normaliseMeter, price, topupBlock, topupProvider } from "../lib/payments.mts";
import { lookupMeter } from "../lib/vtpass.mts";

const n = (v: number) => v.toLocaleString("en-NG");

// The review step before payment: whose meter it is, what they pay and what they get.
// Refuses here, before any payment page opens, when the units couldn't be delivered.
export default async (req: Request) => {
  const body = await readBody(req);
  const meterNumber = normaliseMeter(body?.meterNumber);
  const naira = Number(body?.amountNaira);
  if (!/^\d{6,20}$/.test(meterNumber)) return fail("The meter number should be 6 to 20 digits.");

  if (body?.disco) {
    const disco = findDisco(body.disco);
    if (!disco || !discoEnabled()) return fail("We can't sell tokens for that company yet.", 503);
    if (!Number.isInteger(naira) || naira < MIN_DISCO_NAIRA || naira > MAX_DISCO_NAIRA) return fail(`Enter an amount between ₦${n(MIN_DISCO_NAIRA)} and ₦${n(MAX_DISCO_NAIRA)}.`);
    const type = body.type === "postpaid" ? "postpaid" : "prepaid";
    const holder = await lookupMeter(disco.id, meterNumber, type);
    if (holder === "unavailable") return fail(`${disco.name} isn't answering right now, so we haven't taken a payment. Please try again in a few minutes.`, 503);
    if (!holder) return fail(`${disco.name} has no ${type} meter with that number. Check the number, the company and the meter type.`, 404);
    if (naira < holder.minNaira) return fail(`The smallest amount for this meter is ₦${n(holder.minNaira)}.`);
    if (!(await canSupply(naira))) return fail("We can't supply this amount right now, so we haven't taken a payment. Please try again later.", 503);
    const fee = discoFee()!;
    const saving = await quoteSaving(req, body.invite, { number: meterNumber, email: text(body.email, 200), phone: text(body.phone, 40), kobo: naira * 100, feeKobo: fee * 100 });
    // The total is before any discount: what is paid is totalKobo less savingKobo.
    return json({ ...saving, meterNumber, holder: maskName(holder.name), supplier: disco.name, type, totalKobo: (naira + fee) * 100, serviceChargeKobo: fee * 100, unitsKwhMilli: null });
  }

  if (!Number.isFinite(naira) || naira < MIN_NAIRA || naira > MAX_NAIRA) return fail(`Enter an amount between ₦${n(MIN_NAIRA)} and ₦${n(MAX_NAIRA)}.`);
  if (topupProvider() === "none") return fail("Online top-ups aren't switched on for this site yet. Please try again later or email info@enapoint.com.", 503);
  const [meter] = await db().sql<{ holder_name: string; status: string; tariff_kobo_per_kwh: number; acrel_meter_sn: string | null; acrel_gateway_sn: string | null }>`
    SELECT holder_name, status, tariff_kobo_per_kwh, acrel_meter_sn, acrel_gateway_sn FROM meters WHERE meter_number = ${meterNumber} LIMIT 1`;
  if (!meter) return fail("We couldn't find that meter. Please register it first at enapoint.com/register.", 404);
  const blocked = await topupBlock(meterNumber, meter);
  if (blocked) return fail(blocked, 409);
  const quote = price(Math.round(naira * 100), meter.tariff_kobo_per_kwh);
  return json({ meterNumber, holder: maskName(meter.holder_name || ""), supplier: "ENA", totalKobo: quote.amountKobo, serviceChargeKobo: quote.serviceChargeKobo, unitsKwhMilli: quote.unitsKwhMilli });
};

export const config: Config = {
  path: "/api/meters/check",
  method: "POST",
  rateLimit: { windowSize: 60, windowLimit: 12, aggregateBy: ["ip", "domain"] },
};
