import { db } from "./http.mts";
import { canBuy, config, products, shopKey, stripe, unitMinor, type Currency, type ShopProduct } from "./shop.mts";

/*
 * Keeps the live Stripe account's Products and Prices in step with shop.json.
 *
 * shop.json stays the source of truth for names, descriptions and prices. For every
 * product that can be bought online, the sync makes sure Stripe has:
 *   - one Product, tagged metadata.ena_id = the shop.json id (products the owner
 *     created by hand are adopted through shop.json's "stripeProduct" field);
 *   - an active one-time Price in NGN and in USD at exactly the catalogue amount
 *     (USD is the default price);
 * and archives any other active Price on that Product, so nothing in the Dashboard
 * shows an out-of-date amount. Product photos uploaded in Stripe are kept and shown
 * on /shop; products without one get the site's own photo.
 *
 * The result is saved in stripe_catalogue, which Checkout reads to charge real
 * Price IDs. Checkout only uses a Price ID whose recorded amount equals the
 * current catalogue amount, so a price change in shop.json is never undercharged
 * while the next sync is pending: it falls back to price_data until then.
 *
 * Runs after every successful deploy, hourly, and on demand from the staff console.
 * Creates carry idempotency keys, so overlapping runs can't create duplicates.
 */

const CURRENCIES: Currency[] = ["NGN", "USD"];

export type CatalogueRow = {
  product_id: string; stripe_product: string;
  price_ngn: string | null; price_ngn_minor: number | null;
  price_usd: string | null; price_usd_minor: number | null;
  image_url: string | null; account: string; synced_at: string;
};

export async function catalogueRows(): Promise<Map<string, CatalogueRow>> {
  try {
    const rows = await db().sql<CatalogueRow>`SELECT * FROM stripe_catalogue`;
    return new Map(rows.map((r) => [r.product_id, { ...r, price_ngn_minor: r.price_ngn_minor == null ? null : Number(r.price_ngn_minor), price_usd_minor: r.price_usd_minor == null ? null : Number(r.price_usd_minor) }]));
  } catch (e) {
    console.error("stripe_catalogue read failed:", e instanceof Error ? e.message : e);
    return new Map();
  }
}

/** The synced Stripe Price ID for this product and currency, only if it charges the current catalogue amount. */
export function priceIdFor(row: CatalogueRow | undefined, p: ShopProduct, c: Currency): string | null {
  if (!row) return null;
  const id = c === "NGN" ? row.price_ngn : row.price_usd;
  const minor = c === "NGN" ? row.price_ngn_minor : row.price_usd_minor;
  return id && minor === unitMinor(p, c) ? id : null;
}

/** Card image: the Stripe product photo through Netlify Image CDN, else the site's own photo. */
export function imageFor(row: CatalogueRow | undefined, p: ShopProduct): string {
  if (row?.image_url && /^https:\/\/files\.stripe\.com\//.test(row.image_url)) {
    return `/.netlify/images?url=${encodeURIComponent(row.image_url)}&w=800&h=600&fit=cover&fm=webp`;
  }
  return `/assets/img/shop/${p.image}.webp`;
}

const siteUrl = () => (process.env.URL || "https://www.enapoint.com").replace(/\/$/, "");

async function listAll(path: string): Promise<any[]> {
  const out: any[] = [];
  let after = "";
  for (let page = 0; page < 20; page++) {
    const sep = path.includes("?") ? "&" : "?";
    const { ok, data } = await stripe(`${path}${sep}limit=100${after ? `&starting_after=${after}` : ""}`);
    if (!ok) throw new Error(`Stripe list ${path.split("?")[0]} failed: ${data?.error?.message || "no answer"}`);
    out.push(...data.data);
    if (!data.has_more || !data.data.length) break;
    after = data.data[data.data.length - 1].id;
  }
  return out;
}

async function post(path: string, fields: Record<string, string>, idempotencyKey?: string) {
  const { ok, data } = await stripe(path, new URLSearchParams(fields), idempotencyKey);
  if (!ok) throw new Error(`${path}: ${data?.error?.message || "Stripe didn't answer"}`);
  return data;
}

export type SyncReport = {
  ok: boolean; account: string; skipped?: string;
  products: { id: string; stripeProduct: string; created: boolean; updated: boolean; prices: Partial<Record<Currency, string>>; archived: string[]; error?: string }[];
};

export async function syncCatalogue(): Promise<SyncReport> {
  if (!shopKey()) return { ok: false, account: "", skipped: "ENA_STRIPE_SECRET_KEY is not set in this context.", products: [] };
  const acct = await stripe("account");
  const account = String(acct.data?.id || "");
  if (!acct.ok) return { ok: false, account: "", skipped: `Stripe didn't accept the key: ${acct.data?.error?.message || "no answer"}`, products: [] };
  const expected = String((config as any).stripeAccount || "");
  if (expected && account !== expected) {
    return { ok: false, account, skipped: `ENA_STRIPE_SECRET_KEY belongs to ${account}, not ${expected} (shop.json stripeAccount). Nothing was synced; Checkout keeps using catalogue prices.`, products: [] };
  }

  const stripeProducts = await listAll("products?active=true");
  const prices = await listAll("prices?active=true&type=one_time");
  const report: SyncReport = { ok: true, account, products: [] };
  // A photo uploaded in Stripe for one product is reused for new products that share its image (e.g. every battery size).
  const isStripeImage = (u: unknown) => typeof u === "string" && /^https:\/\/files\.stripe\.com\//.test(u);
  const shared = new Map<string, string>();
  for (const p of products()) {
    const sp = stripeProducts.find((x) => x.metadata?.ena_id === p.id || x.id === (p as any).stripeProduct);
    if (sp && isStripeImage(sp.images?.[0]) && !shared.has(p.image)) shared.set(p.image, sp.images[0]);
  }

  for (const p of products().filter(canBuy)) {
    const line: SyncReport["products"][number] = { id: p.id, stripeProduct: "", created: false, updated: false, prices: {}, archived: [] };
    report.products.push(line);
    try {
      const adopt = String((p as any).stripeProduct || "");
      let sp = stripeProducts.find((x) => x.metadata?.ena_id === p.id)
        || stripeProducts.find((x) => x.id === adopt && !x.metadata?.ena_id)
        || stripeProducts.find((x) => !x.metadata?.ena_id && String(x.name).trim().toLowerCase() === p.name.toLowerCase());

      const fields: Record<string, string> = {
        name: p.name,
        description: p.description,
        "metadata[ena_id]": p.id,
        "metadata[sku]": p.sku,
        "metadata[category]": p.category,
        "metadata[unit]": p.unit,
      };
      if (!sp) {
        sp = await post("products", { ...fields, "images[0]": shared.get(p.image) || `${siteUrl()}/assets/img/shop/${p.image}.webp` }, `ena-product-${p.id}`)
          .catch(() => post("products", fields, `ena-product-${p.id}-noimg`));
        line.created = true;
      } else if (sp.name !== p.name || sp.description !== p.description || sp.metadata?.ena_id !== p.id || sp.metadata?.sku !== p.sku
        || sp.metadata?.category !== p.category || sp.metadata?.unit !== p.unit) {
        sp = await post(`products/${sp.id}`, fields);
        line.updated = true;
      }
      line.stripeProduct = sp.id;

      // One active Price per currency at exactly the catalogue amount.
      const mine = prices.filter((x) => x.product === sp.id && !x.recurring);
      const chosen: Partial<Record<Currency, any>> = {};
      for (const c of CURRENCIES) {
        const want = unitMinor(p, c);
        let price = mine.find((x) => x.currency === c.toLowerCase() && Number(x.unit_amount) === want);
        if (!price) {
          try {
            price = await post("prices", {
              product: sp.id, currency: c.toLowerCase(), unit_amount: String(want), tax_behavior: "inclusive",
              nickname: `${p.name} (${c}, VAT incl.)`, "metadata[ena_id]": p.id,
            }, `ena-price-${p.id}-${c}-${want}`);
          } catch (e) {
            // A currency this account can't price in (e.g. NGN not enabled) is left unsynced; Checkout uses price_data for it.
            line.error = `${c}: ${e instanceof Error ? e.message : e}`;
            continue;
          }
        }
        chosen[c] = price;
        line.prices[c] = price.id;
      }

      if (chosen.USD && sp.default_price !== chosen.USD.id) {
        sp = await post(`products/${sp.id}`, { default_price: chosen.USD.id });
        line.updated = true;
      }
      const keep = new Set(Object.values(chosen).map((x) => x.id));
      for (const old of mine) {
        if (keep.has(old.id)) continue;
        // Only archive the old price in a currency we now have a correct price for.
        if (!CURRENCIES.some((c) => chosen[c] && old.currency === c.toLowerCase())) continue;
        await post(`prices/${old.id}`, { active: "false" }).then(() => line.archived.push(old.id)).catch(() => {});
      }

      const image = Array.isArray(sp.images) && isStripeImage(sp.images[0]) ? sp.images[0] : null;
      await db().sql`
        INSERT INTO stripe_catalogue (product_id, stripe_product, price_ngn, price_ngn_minor, price_usd, price_usd_minor, image_url, account, synced_at)
        VALUES (${p.id}, ${sp.id}, ${chosen.NGN?.id ?? null}, ${chosen.NGN ? Number(chosen.NGN.unit_amount) : null},
                ${chosen.USD?.id ?? null}, ${chosen.USD ? Number(chosen.USD.unit_amount) : null}, ${image}, ${account}, now())
        ON CONFLICT (product_id) DO UPDATE SET stripe_product = EXCLUDED.stripe_product,
          price_ngn = EXCLUDED.price_ngn, price_ngn_minor = EXCLUDED.price_ngn_minor,
          price_usd = EXCLUDED.price_usd, price_usd_minor = EXCLUDED.price_usd_minor,
          image_url = EXCLUDED.image_url, account = EXCLUDED.account, synced_at = now()`;
    } catch (e) {
      report.ok = false;
      line.error = e instanceof Error ? e.message : String(e);
    }
  }
  return report;
}

export function summarise(r: SyncReport) {
  if (r.skipped) return `stripe catalogue sync skipped: ${r.skipped}`;
  const created = r.products.filter((p) => p.created).length;
  const updated = r.products.filter((p) => p.updated).length;
  const archived = r.products.reduce((n, p) => n + p.archived.length, 0);
  const errors = r.products.filter((p) => p.error).map((p) => `${p.id}: ${p.error}`);
  return `stripe catalogue sync (${r.account}): ${r.products.length} products, ${created} created, ${updated} updated, ${archived} old prices archived${errors.length ? `; problems: ${errors.join(" | ")}` : ""}`;
}
