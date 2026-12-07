import config from "./shop.json" with { type: "json" };

/*
 * The /shop catalogue and its Stripe connection. Prices come from shop.json, never
 * from the browser.
 *
 * The shop has its own key, ENA_STRIPE_SECRET_KEY, instead of reusing
 * STRIPE_SECRET_KEY, so it only takes money once ENA's own Stripe account has been
 * set deliberately. Without the key the page shows "Request a quote" on everything.
 */

export { config };
export type ShopProduct = (typeof config.products)[number];

const rawKey = () => (process.env.ENA_STRIPE_SECRET_KEY || "").trim();
export const isTestKey = () => /^(sk|rk)_test_/.test(rawKey());

// On the live site a test key would let people place orders without paying, so it
// counts as no key there. Test keys work everywhere else (previews, local).
const onLiveSite = () => (globalThis as any).Netlify?.context?.deploy?.context === "production";
export const shopKey = () => (isTestKey() && onLiveSite() ? "" : rawKey());
export const MAX_QUANTITY = 5;

export const findProduct = (id: string) => config.products.find((p) => p.id === id);
export const canBuy = (p: ShopProduct) => p.mode === "buy" && typeof p.priceUsd === "number" && p.priceUsd > 0;

export async function stripe(path: string, body?: URLSearchParams) {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${shopKey()}` },
    body,
  }).catch(() => null);
  const data = res ? await res.json().catch(() => null) : null;
  return { ok: Boolean(res?.ok && data), status: res?.status ?? 0, data };
}
