import type { Config, Context } from "@netlify/functions";
import { db, fail, json, readBody, reference, text } from "../lib/http.mts";
import { logEvent, type OrderRow } from "../lib/payments.mts";
import {
  ALL_COUNTRIES, CHECKOUT_OFF_MESSAGE, MAX_CART_LINES, MAX_MINOR, MAX_QUANTITY, POLICY, WEST_AFRICA, canBuy, checkoutEnabled, createSession,
  defaultCurrency, findProduct, parseCurrency, stripe, unitMinor, type Currency, type ShopProduct,
} from "../lib/shop.mts";
import { catalogueRows, priceIdFor } from "../lib/stripe-catalogue.mts";

/*
 * Opens a Stripe Checkout page for a basket of catalogue products (or one product,
 * the old { product, quantity } body). Prices come from shop.json and the synced
 * Stripe Price IDs, never from the browser. A pending order is recorded first; the
 * signed webhook marks it paid.
 */
type Line = { product: ShopProduct; quantity: number };

function readItems(body: Record<string, unknown> | null): Line[] | string {
  const raw = Array.isArray(body?.items) ? (body!.items as unknown[]) : body?.product ? [{ product: body.product, quantity: body.quantity ?? 1 }] : [];
  if (!raw.length) return "Your basket is empty.";
  if (raw.length > MAX_CART_LINES) return `A basket can hold up to ${MAX_CART_LINES} different products.`;
  const lines = new Map<string, Line>();
  for (const item of raw) {
    const r = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const product = findProduct(text(r.product, 60));
    if (!product) return "We couldn't find one of the products in your basket. Please refresh the page.";
    if (!canBuy(product)) return `${product.name} is sold by quote. Please contact sales.`;
    const quantity = Number(r.quantity ?? 1);
    const total = (lines.get(product.id)?.quantity ?? 0) + quantity;
    if (!Number.isInteger(quantity) || quantity < 1 || total > MAX_QUANTITY) return `Choose a quantity from 1 to ${MAX_QUANTITY} for ${product.name}.`;
    lines.set(product.id, { product, quantity: total });
  }
  return [...lines.values()];
}

const totalMinor = (lines: Line[], c: Currency) => lines.reduce((n, l) => n + unitMinor(l.product, c) * l.quantity, 0);

export default async (req: Request, context: Context) => {
  const origin = new URL(req.url).origin;
  if (!checkoutEnabled()) return fail(CHECKOUT_OFF_MESSAGE, 503);
  const body = await readBody(req);
  const lines = readItems(body);
  if (typeof lines === "string") return fail(lines, 400);

  const wanted: Currency = parseCurrency(body?.currency) ?? defaultCurrency(context.geo?.country?.code);
  // Naira totals above ₦9,999,999.99 can't be paid by every card brand, so the whole basket is charged in dollars.
  const currency: Currency = wanted === "NGN" && totalMinor(lines, "NGN") > MAX_MINOR ? "USD" : wanted;
  const westAfricaOnly = lines.some((l) => l.product.westAfricaOnly);
  const synced = await catalogueRows();

  const items = lines.map((l) => ({ product: l.product.id, productName: l.product.name, sku: l.product.sku, quantity: l.quantity }));
  const first = items[0];
  const ref = reference("SHOP", 8);
  const sql = db().sql;
  const [order] = await sql<OrderRow>`
    INSERT INTO orders (reference, purpose, amount_kobo, provider, currency, metadata)
    VALUES (${ref}, 'shop', ${totalMinor(lines, currency)}, 'stripe', ${currency},
            ${JSON.stringify({ items, product: first.product, productName: first.productName, sku: first.sku, quantity: first.quantity, requestedCurrency: wanted })}::jsonb)
    RETURNING *`;

  const summary = items.map((i) => `${i.quantity} x ${i.productName}`).join(", ");
  const build = (c: Currency, useStripeIds: boolean) => {
    const p = new URLSearchParams({
      mode: "payment",
      client_reference_id: ref,
      success_url: `${origin}/shop/thank-you?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/shop`,
      billing_address_collection: "required",
      "phone_number_collection[enabled]": "true",
      "custom_text[submit][message]": `${POLICY.join(" ")} See our [terms](${origin}/shop/terms).`,
      "custom_text[shipping_address][message]": westAfricaOnly
        ? "Lithium batteries are delivered within West Africa only. Delivery is quoted and paid separately after your order."
        : "Delivery is quoted and paid separately after your order. About 1 week within West Africa, about 2 weeks elsewhere.",
      "metadata[kind]": "shop",
      "metadata[reference]": ref,
      "metadata[items]": items.map((i) => `${i.product}:${i.quantity}`).join(",").slice(0, 500),
      "metadata[product]": first.product,
      "metadata[quantity]": String(first.quantity),
      "payment_intent_data[description]": `${summary} (${ref})`.slice(0, 1000),
      "payment_intent_data[metadata][reference]": ref,
      "payment_intent_data[metadata][items]": items.map((i) => `${i.product}:${i.quantity}`).join(",").slice(0, 500),
    });
    lines.forEach((l, i) => {
      const row = synced.get(l.product.id);
      const priceId = useStripeIds ? priceIdFor(row, l.product, c) : null;
      p.set(`line_items[${i}][quantity]`, String(l.quantity));
      if (priceId) {
        p.set(`line_items[${i}][price]`, priceId);
        return;
      }
      p.set(`line_items[${i}][price_data][currency]`, c.toLowerCase());
      p.set(`line_items[${i}][price_data][unit_amount]`, String(unitMinor(l.product, c)));
      p.set(`line_items[${i}][price_data][tax_behavior]`, "inclusive");
      if (useStripeIds && row?.stripe_product) {
        p.set(`line_items[${i}][price_data][product]`, row.stripe_product);
      } else {
        p.set(`line_items[${i}][price_data][product_data][name]`, l.product.name);
        p.set(`line_items[${i}][price_data][product_data][description]`, `${l.product.description} ${l.product.unit}. VAT included.`);
        p.set(`line_items[${i}][price_data][product_data][metadata][ena_id]`, l.product.id);
      }
    });
    (westAfricaOnly ? WEST_AFRICA : ALL_COUNTRIES).forEach((code, i) => p.append(`shipping_address_collection[allowed_countries][${i}]`, code));
    return p;
  };

  const session = await createSession(build, currency);
  if (!session.ok || !session.data?.url) {
    await sql`UPDATE orders SET status = 'failed' WHERE id = ${order.id}`;
    await logEvent(order, "stripe", "initialize-failed", { httpStatus: session.status, code: session.data?.error?.code ?? "", message: session.data?.error?.message ?? "" });
    console.error("shop checkout failed", session.status, session.data?.error?.type, session.data?.error?.code, session.data?.error?.message);
    return fail("We couldn't open the payment page. Please try again.", 502);
  }
  const charge = { currency: session.currency, amountMinor: Number(session.data.amount_total) };
  // The session total must be what the catalogue says; anything else means a synced Price drifted.
  if (charge.amountMinor !== totalMinor(lines, session.currency)) {
    await stripe(`checkout/sessions/${session.data.id}/expire`, new URLSearchParams());
    await sql`UPDATE orders SET status = 'failed' WHERE id = ${order.id}`;
    await logEvent(order, "stripe", "total-mismatch", { expected: totalMinor(lines, session.currency), received: charge.amountMinor });
    return fail("We couldn't open the payment page. Please try again.", 502);
  }
  await sql`
    UPDATE orders SET stripe_session_id = ${session.data.id}, provider_ref = ${session.data.id}, authorization_url = ${session.data.url},
      currency = ${session.currency}, amount_kobo = ${charge.amountMinor},
      metadata = metadata || ${JSON.stringify({ charge, ngnFallback: session.fellBack, stripePrices: session.usedStripeIds })}::jsonb
    WHERE id = ${order.id}`;
  if (session.fellBack) await logEvent(order, "stripe", "ngn-rejected-charged-usd", charge);
  return json({ url: session.data.url, reference: ref, currency: session.currency, requestedCurrency: wanted }, 201);
};

export const config: Config = {
  path: "/api/shop/checkout",
  method: "POST",
  rateLimit: { windowSize: 60, windowLimit: 20, aggregateBy: ["ip", "domain"] },
};
