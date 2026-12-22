import type { Config, Context } from "@netlify/functions";
import { json } from "../lib/http.mts";
import { topupProvider, TOPUP_AMOUNTS } from "../lib/payments.mts";
import {
  MAX_MINOR, MAX_QUANTITY, NGN_PER_USD, POLICY, canBuy, checkoutEnabled, config as shop, defaultCurrency, isTestKey, products, unitMinor,
} from "../lib/shop.mts";

// The catalogue as the pages render it. "buyable" is false everywhere until the
// Stripe key is set, so the pages show "Request a quote" instead of "Buy now".
export default async (_req: Request, context: Context) => {
  const on = checkoutEnabled();
  const country = context.geo?.country?.code || "";
  return json({
    checkout: on,
    checkoutMessage: on ? "" : "Online payment isn't switched on for this site yet. Request a quote and our sales team will send payment details.",
    testMode: on && isTestKey(),
    country,
    defaultCurrency: defaultCurrency(country),
    ngnPerUsd: NGN_PER_USD,
    maxQuantity: MAX_QUANTITY,
    collection: shop.collection,
    policy: POLICY,
    topups: { provider: topupProvider(), amounts: TOPUP_AMOUNTS },
    products: products().map((p) => {
      const { sku: _sku, ...shown } = p;
      return {
        ...shown,
        buyable: on && canBuy(p),
        // Totals above this many units can't be charged in naira (₦9,999,999.99, the most every card brand accepts), so they're charged in dollars.
        maxNgnQuantity: canBuy(p) ? Math.floor(MAX_MINOR / unitMinor(p, "NGN")) : 0,
      };
    }),
  });
};

export const config: Config = { path: "/api/shop", method: "GET" };
