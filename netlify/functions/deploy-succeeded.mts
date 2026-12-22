import { summarise, syncCatalogue } from "../lib/stripe-catalogue.mts";

// Runs once after every successful deploy, so a price change in shop.json reaches
// Stripe as soon as it's live. Without a Stripe key (previews) it does nothing.
export default async () => {
  try {
    console.log(summarise(await syncCatalogue()));
  } catch (e) {
    console.error("stripe catalogue sync failed:", e instanceof Error ? e.message : e);
  }
  return new Response("ok");
};
