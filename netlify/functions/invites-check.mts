import type { Config } from "@netlify/functions";
import { checkInvites } from "../lib/invites.mts";

// Every hour: gives inviters their discount three days after a friend's first purchase was delivered.
export default async () => { await checkInvites(); };

export const config: Config = { schedule: "@hourly" };
