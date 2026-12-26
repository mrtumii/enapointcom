import type { Config } from "@netlify/functions";
import { nigerianPhone, payFields, quoteBill, titleOf } from "../lib/bills.mts";
import { buyerOf, onlyOnce, whatBecame } from "../lib/buyer.mts";
import { type Buyer, canSupply, openSupplied } from "../lib/disco.mts";
import { withSaving } from "../lib/invites.mts";
import { fail, isEmail, readBody, text } from "../lib/http.mts";

// Opens the Paystack page for airtime, data, TV, internet or an exam PIN. Everything is checked again
// here, and a price that moved since the review step sends the customer back to look at it.
export default async (req: Request) => {
  const body = await readBody(req);
  if (body?.check === true) return whatBecame(req, body);
  const buyer = await buyerOf(req, body);
  if (buyer instanceof Response) return buyer;
  return onlyOnce(buyer, () => purchase(req, body, buyer));
};

async function purchase(req: Request, body: Record<string, unknown> | null, buyer: Buyer | null): Promise<Response> {
  const email = text(body?.email, 200);
  if (!isEmail(email)) return fail("Please enter a valid email address for your receipt.");
  const q = await quoteBill({ ...body, find: false });
  if (q instanceof Response) return q;
  const phone = nigerianPhone(q.service.account === "phone" ? q.account : body?.phone);
  if (!phone) return fail("Please enter your phone number, such as 0803 000 0000.");
  if (Number(body?.totalKobo) !== q.totalKobo) return fail("The price has changed since you looked. We haven't taken a payment. Go back and check it again.", 409);
  if (!(await canSupply(q.kobo / 100))) return fail("We can't supply this right now, so we haven't taken a payment. Please try again later.", 503);

  return withSaving(req, body, { kind: q.service.kind, number: q.account, email, phone, kobo: q.kobo, feeKobo: q.feeKobo }, (saving) => openSupplied(req, {
    saving, buyer,
    purpose: "bill", email, phone, meterNumber: "", kobo: q.kobo, feeKobo: q.feeKobo, productName: titleOf(q.service),
    supply: {
      id: q.service.id, name: titleOf(q.service), kind: q.service.kind, account: q.account, holder: q.holder, plan: q.planName || undefined, needsPin: Boolean(q.service.pin),
      fields: payFields(q.service, { account: q.account, phone, plan: q.plan, kobo: q.kobo, renew: q.renew }),
    },
  }));
}

export const config: Config = {
  path: "/api/bills/initialize",
  method: "POST",
  rateLimit: { windowSize: 60, windowLimit: 10, aggregateBy: ["ip", "domain"] },
};
