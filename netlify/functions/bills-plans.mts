import type { Config } from "@netlify/functions";
import { findService, plansFor } from "../lib/bills.mts";
import { fail, json } from "../lib/http.mts";

// The plans on sale for one service, with their prices, as VTpass lists them.
export default async (req: Request) => {
  const service = findService(new URL(req.url).searchParams.get("service"));
  if (!service || service.kind === "airtime") return fail("We can't sell that yet.", 503);
  const plans = await plansFor(service);
  if (!plans) return fail(`We can't read ${service.name}'s plans right now. Please try again in a few minutes.`, 503);
  return json({ plans });
};

export const config: Config = {
  path: "/api/bills/plans",
  method: "GET",
  rateLimit: { windowSize: 60, windowLimit: 30, aggregateBy: ["ip", "domain"] },
};
