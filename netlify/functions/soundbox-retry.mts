import type { Config } from "@netlify/functions";
import { flush, pending } from "../lib/soundbox.mts";

// Publishes "payment received" announcements the webhook couldn't deliver straight
// away (broker briefly unreachable). Does nothing until the soundbox is configured.
export default async () => {
  const rows = await pending();
  if (!rows.length) return;
  const { sent, failed } = await flush(rows);
  console.log(`[soundbox] retry: ${sent} sent, ${failed} still pending`);
};

export const config: Config = { schedule: "* * * * *" };
