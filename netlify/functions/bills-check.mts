import type { Config } from "@netlify/functions";
import { quoteBill, titleOf } from "../lib/bills.mts";
import { canSupply } from "../lib/disco.mts";
import { fail, json, readBody } from "../lib/http.mts";

// The review step before a bill is paid: whose it is, what they get and what they pay.
export default async (req: Request) => {
  const q = await quoteBill(await readBody(req));
  if (q instanceof Response) return q;
  if (q.kobo && !(await canSupply(q.kobo / 100))) return fail("We can't supply this right now, so we haven't taken a payment. Please try again later.", 503);
  return json({
    title: titleOf(q.service), account: q.account, holder: q.holder, renewal: q.renewal, plan: q.planName || null,
    amountKobo: q.kobo, serviceChargeKobo: q.feeKobo, totalKobo: q.totalKobo,
  });
};

export const config: Config = {
  path: "/api/bills/check",
  method: "POST",
  rateLimit: { windowSize: 60, windowLimit: 12, aggregateBy: ["ip", "domain"] },
};
