import type { Config } from "@netlify/functions";
import { checkWallets } from "../lib/wallet.mts";

// Every hour: follows withdrawals until they have arrived, and checks every balance against the money log.
export default async () => { await checkWallets(); };

export const config: Config = { schedule: "@hourly" };
