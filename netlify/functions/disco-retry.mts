import type { Config } from "@netlify/functions";
import { supplyWaiting } from "../lib/disco.mts";

// Finishes paid Disco orders whose token didn't come straight away. Does nothing until Disco sales are on.
export default async () => {
  const waiting = await supplyWaiting();
  if (waiting) console.log(`[disco] worked on ${waiting} waiting orders`);
};

export const config: Config = { schedule: "*/2 * * * *" };
