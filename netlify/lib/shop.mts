import config from "./shop.json" with { type: "json" };

/*
 * The shop catalogue and its Stripe connection. Prices come from shop.json, never
 * from the browser: priceNgn is the naira price (VAT included) and the dollar price
 * is always ROUND(priceNgn / ngnPerUsd), so changing ngnPerUsd re-prices everything.
 *
 * The shop has its own key, ENA_STRIPE_SECRET_KEY, instead of reusing
 * STRIPE_SECRET_KEY, so it only takes money once ENA's own Stripe account has been
 * set deliberately. Without the key every page shows "Request a quote" instead of
 * "Buy now", and the checkout endpoints answer with a clear 503.
 */

export { config };
type RawProduct = (typeof config.products)[number];
export type Currency = "NGN" | "USD";
export type ShopProduct = RawProduct & { priceUsd: number | null };

export const NGN_PER_USD = Number(config.ngnPerUsd);
export const toUsd = (naira: number) => Math.round(naira / NGN_PER_USD);

const rawKey = () => (process.env.ENA_STRIPE_SECRET_KEY || "").trim();
export const isTestKey = () => /^(sk|rk)_test_/.test(rawKey());

/** "production", "deploy-preview", "branch-deploy" or "dev". */
export const deployContext = (): string =>
  (globalThis as any).Netlify?.context?.deploy?.context || process.env.CONTEXT || "dev";
export const onLiveSite = () => deployContext() === "production";

// On the live site a test key would let people place orders without paying, so it
// counts as no key there. Test keys work everywhere else (previews, local).
export const shopKey = () => (isTestKey() && onLiveSite() ? "" : rawKey());
export const checkoutEnabled = () => Boolean(shopKey());
export const CHECKOUT_OFF_MESSAGE = "Online payment isn't switched on for this site yet. Please request a quote and our sales team will send payment details.";

export const MAX_QUANTITY = 5;
// Stripe's per-payment ceiling for cards is 12 digits in the minor unit, but American
// Express allows only 9, so naira totals are capped at 999,999,999 kobo (₦9,999,999.99).
export const MAX_MINOR = 999_999_999;

const withUsd = (p: RawProduct): ShopProduct => ({ ...p, priceUsd: typeof p.priceNgn === "number" ? toUsd(p.priceNgn) : null });
export const products = (): ShopProduct[] => config.products.map(withUsd);
export const findProduct = (id: string) => products().find((p) => p.id === id);
export const canBuy = (p: ShopProduct) => p.mode === "buy" && typeof p.priceNgn === "number" && p.priceNgn > 0;

/** Unit price in the currency's minor unit (kobo or cents). */
export const unitMinor = (p: ShopProduct, currency: Currency) => (currency === "NGN" ? p.priceNgn! * 100 : p.priceUsd! * 100);

/**
 * Naira totals above MAX_MINOR (₦9,999,999.99) are charged in US dollars at the
 * catalogue's dollar price, so every card brand can pay. createSession also retries in
 * dollars if Stripe turns a naira amount down as too large.
 */
export function chargeCurrency(p: ShopProduct, quantity: number, wanted: Currency): Currency {
  return wanted === "NGN" && unitMinor(p, "NGN") * quantity > MAX_MINOR ? "USD" : wanted;
}

// ECOWAS members plus Mauritania.
export const WEST_AFRICA = ["BJ", "BF", "CV", "CI", "GM", "GH", "GN", "GW", "LR", "ML", "MR", "NE", "NG", "SN", "SL", "TG"];
// Every country Stripe Checkout accepts for shipping_address_collection.
export const ALL_COUNTRIES = (
  "AC AD AE AF AG AI AL AM AO AQ AR AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CD CF CG CH CI CK CL CM CN CO CR CV CW CY CZ " +
  "DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HN HR HT HU ID IE IL IM IN IO IQ IS IT JE JM JO JP " +
  "KE KG KH KI KM KN KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MK ML MM MN MO MQ MR MS MT MU MV MW MX MY MZ NA NC NE NG NI NL NO NP NR NU NZ OM " +
  "PA PE PF PG PH PK PL PM PN PR PS PT PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SZ TA TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW " +
  "TZ UA UG US UY UZ VA VC VE VG VN VU WF WS XK YE YT ZA ZM ZW"
).split(" ");

/** Visitors in Nigeria see naira by default; everyone else sees dollars. */
export const defaultCurrency = (country: string | undefined): Currency => (country === "NG" ? "NGN" : "USD");
export const parseCurrency = (value: unknown): Currency | null => {
  const c = String(value || "").toUpperCase();
  return c === "NGN" || c === "USD" ? c : null;
};

/** The owner's sales policy. Shown on /products, /shop and inside Stripe Checkout. */
export const POLICY = [
  "No refunds. Faulty items are replaced.",
  "Prices include Nigerian VAT.",
  "Delivery is paid by the customer and quoted per order after you pay; it is not charged at checkout.",
  "Delivery takes about 1 week within West Africa and about 2 weeks outside West Africa, including Europe.",
  "Lithium batteries are delivered within West Africa only.",
];

export async function stripe(path: string, body?: URLSearchParams, idempotencyKey?: string) {
  const headers: Record<string, string> = { authorization: `Bearer ${shopKey()}` };
  if (body && idempotencyKey) headers["idempotency-key"] = idempotencyKey;
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers,
    body,
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  const data = res ? await res.json().catch(() => null) : null;
  return { ok: Boolean(res?.ok && data), status: res?.status ?? 0, data };
}

/** True when Stripe turned a request down because of the currency (e.g. NGN not enabled). */
export function currencyRejected(data: any): boolean {
  const e = data?.error;
  if (!e) return false;
  const text = `${e.param || ""} ${e.code || ""} ${e.message || ""}`.toLowerCase();
  return text.includes("currency") || text.includes("amount_too_large") || text.includes("amount_too_small");
}

/** True when Stripe didn't recognise a Price or Product ID we sent (e.g. the key now belongs to another account). */
export function catalogueIdRejected(data: any): boolean {
  const e = data?.error;
  return Boolean(e && (e.code === "resource_missing" || /no such (price|product)/i.test(String(e.message || ""))));
}

/**
 * Creates a Checkout Session. build(currency, useStripeIds) returns the form body.
 * Line items use the synced Stripe Price IDs first; if Stripe doesn't know them, the
 * session is rebuilt with price_data from shop.json. If Stripe rejects NGN, it retries
 * once in USD.
 */
export async function createSession(build: (currency: Currency, useStripeIds: boolean) => URLSearchParams, currency: Currency) {
  let used = currency;
  let ids = true;
  let result = await stripe("checkout/sessions", build(used, ids));
  if (!result.ok && catalogueIdRejected(result.data)) {
    console.warn("stripe rejected catalogue ids, retrying with price_data:", result.data?.error?.code);
    ids = false;
    result = await stripe("checkout/sessions", build(used, ids));
  }
  let fellBack = false;
  if (!result.ok && currency === "NGN" && currencyRejected(result.data)) {
    console.warn("stripe rejected NGN, retrying in USD:", result.data?.error?.code, result.data?.error?.message);
    used = "USD";
    fellBack = true;
    result = await stripe("checkout/sessions", build("USD", ids));
    if (!result.ok && ids && catalogueIdRejected(result.data)) result = await stripe("checkout/sessions", build("USD", false));
  }
  return { ...result, currency: used, fellBack, usedStripeIds: ids };
}

export const MAX_CART_LINES = 15;
