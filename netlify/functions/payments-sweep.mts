import type { Config } from "@netlify/functions";
import { findMissedPayments } from "../lib/fulfil.mts";

// Finds payments whose webhook never reached us, so a customer who closed the page still gets what they paid for.
export default async () => {
  const asked = await findMissedPayments();
  if (asked) console.log(`[payments] asked about ${asked} unpaid orders`);
};

export const config: Config = { schedule: "*/2 * * * *" };
