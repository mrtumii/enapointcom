import type { Config } from "@netlify/functions";
import { guardAdmin } from "../lib/auth.mts";
import { json } from "../lib/http.mts";
import { summarise, syncCatalogue } from "../lib/stripe-catalogue.mts";

// Staff console: GET shows the last sync, POST syncs the catalogue to Stripe now.
export default async (req: Request) => {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const report = await syncCatalogue();
  console.log(summarise(report));
  return json({ summary: summarise(report), ...report }, report.skipped ? 503 : 200);
};

export const config: Config = { path: "/api/shop/stripe-sync", method: "POST" };
