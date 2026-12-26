import type { Config } from "@netlify/functions";
import { tidyAccounts } from "../lib/account.mts";

// Every day: deletes old sign-in codes, and sign-ins that ran out.
export default async () => { await tidyAccounts(); };

export const config: Config = { schedule: "@daily" };
