import type { Config } from "@netlify/functions";
import { summarise, syncCatalogue } from "../lib/stripe-catalogue.mts";

// Hourly: keeps Stripe's Products and Prices matching shop.json, and picks up product
// photos changed in the Stripe Dashboard. Scheduled functions only run on the live site.
export default async () => {
  const report = await syncCatalogue();
  console.log(summarise(report));
};

export const config: Config = { schedule: "17 * * * *" };
