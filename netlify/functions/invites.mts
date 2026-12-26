import type { Config } from "@netlify/functions";
import { accountOf } from "../lib/account.mts";
import { fail, json } from "../lib/http.mts";
import { invitesEnabled, invitesOf } from "../lib/invites.mts";

// The signed-in customer's invite code, and how many discounts it has earned.
export default async (req: Request) => {
  if (!invitesEnabled()) return fail("Invites aren't switched on right now.", 503);
  const account = await accountOf(req);
  return account ? json(await invitesOf(account)) : fail("Please sign in again.", 401);
};

export const config: Config = {
  path: "/api/invites",
  method: "GET",
  rateLimit: { windowSize: 60, windowLimit: 40, aggregateBy: ["ip", "domain"] },
};
