import type { Config } from "@netlify/functions";
import { canSupply, discoEnabled, discoFeeFor, findDisco, MAX_DISCO_NAIRA, MIN_DISCO_NAIRA, openSupplied } from "../lib/disco.mts";
import { nigerianPhone } from "../lib/bills.mts";
import { maskName } from "../lib/holder.mts";
import { fail, isEmail, readBody, text } from "../lib/http.mts";
import { normaliseMeter } from "../lib/payments.mts";
import { lookupMeter } from "../lib/vtpass.mts";

// Opens the Paystack page for a Disco token. The meter and our supply are checked again
// here, so a payment page never opens for a token we already know we can't buy.
export default async (req: Request) => {
  const body = await readBody(req);
  const disco = findDisco(body?.disco);
  if (!discoEnabled() || !disco) return fail("We can't sell tokens for that company yet.", 503);
  const email = text(body?.email, 200);
  // Family abroad buy too, so a foreign number is fine. Nonsense isn't: the company would refuse it after the customer paid.
  const typed = text(body?.phone, 40).replace(/[^\d+]/g, "");
  const phone = nigerianPhone(typed) || (/^\+?\d{10,15}$/.test(typed) ? typed : "");
  const meterNumber = normaliseMeter(body?.meterNumber);
  const naira = Number(body?.amountNaira);
  const type = body?.type === "postpaid" ? "postpaid" : "prepaid";
  if (!/^\d{6,20}$/.test(meterNumber)) return fail("The meter number should be 6 to 20 digits.");
  if (!isEmail(email)) return fail("Please enter a valid email address for your receipt.");
  if (!phone) return fail("Please enter your phone number. The electricity company asks for it.");
  if (!Number.isInteger(naira) || naira < MIN_DISCO_NAIRA || naira > MAX_DISCO_NAIRA) {
    return fail(`Enter an amount between ₦${MIN_DISCO_NAIRA.toLocaleString("en-NG")} and ₦${MAX_DISCO_NAIRA.toLocaleString("en-NG")}.`);
  }
  // What the review step showed. A page that doesn't send it still gets the server's price, and Paystack shows it.
  if (body?.totalKobo !== undefined && Number(body.totalKobo) !== (naira + discoFeeFor(naira)) * 100) {
    return fail("The price has changed since you looked. We haven't taken a payment. Go back and check it again.", 409);
  }
  const [holder, supplied] = await Promise.all([lookupMeter(disco.id, meterNumber, type), canSupply(naira)]);
  if (!holder || holder === "unavailable" || naira < holder.minNaira || !supplied) {
    return fail("We couldn't confirm this purchase with the electricity company, so we haven't taken a payment. Please check the details and try again.", 409);
  }

  return openSupplied(req, {
    purpose: "disco-token", email, phone, meterNumber, kobo: naira * 100, feeKobo: discoFeeFor(naira) * 100,
    supply: { id: disco.id, name: disco.name, type, holder: maskName(holder.name) },
  });
};

export const config: Config = {
  path: "/api/disco/initialize",
  method: "POST",
  rateLimit: { windowSize: 60, windowLimit: 10, aggregateBy: ["ip", "domain"] },
};
