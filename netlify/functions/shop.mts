import type { Config } from "@netlify/functions";
import { json } from "../lib/http.mts";
import { MAX_QUANTITY, canBuy, config as shop, isTestKey, shopKey } from "../lib/shop.mts";

export default async () => {
  const key = shopKey();
  return json({
    checkout: Boolean(key),
    testMode: Boolean(key) && isTestKey(),
    maxQuantity: MAX_QUANTITY,
    collection: shop.collection,
    products: shop.products.map((p) => ({ ...p, buyable: Boolean(key) && canBuy(p) })),
  });
};

export const config: Config = { path: "/api/shop", method: "GET" };
