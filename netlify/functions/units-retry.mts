import type { Config } from "@netlify/functions";
import { retryUnits } from "../lib/payments.mts";

// Credits paid top-ups the meter service couldn't take straight away (service or
// meter briefly unreachable). Does nothing until the meter service is configured.
export default async () => {
  const { tried, delivered } = await retryUnits();
  if (tried) console.log(`[units] retry: ${delivered} of ${tried} delivered`);
};

export const config: Config = { schedule: "*/2 * * * *" };
