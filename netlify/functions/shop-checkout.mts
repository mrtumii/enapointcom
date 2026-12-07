import type { Config } from "@netlify/functions";
import { fail, json, readBody, text } from "../lib/http.mts";
import { MAX_QUANTITY, canBuy, config as shop, findProduct, shopKey, stripe } from "../lib/shop.mts";

// Opens a Stripe Checkout page for one catalogue product. Orders are kept in
// ENA's Stripe Dashboard, with the product id and quantity in the payment's metadata.
export default async (req: Request) => {
  if (!shopKey()) return fail("Online checkout isn't switched on yet. Please request a quote.", 409);
  const body = await readBody(req);
  const product = findProduct(text(body?.product, 60));
  if (!product) return fail("We couldn't find that product.", 404);
  if (!canBuy(product)) return fail("This product is sold by quote. Please contact sales.", 409);
  const quantity = Number(body?.quantity ?? 1);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) return fail(`Choose a quantity from 1 to ${MAX_QUANTITY}.`);

  const origin = new URL(req.url).origin;
  const p = new URLSearchParams({
    mode: "payment",
    success_url: `${origin}/shop/thank-you?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/shop`,
    billing_address_collection: "required",
    "phone_number_collection[enabled]": "true",
    "line_items[0][quantity]": String(quantity),
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(Math.round(product.priceUsd! * 100)),
    "line_items[0][price_data][product_data][name]": product.name,
    "line_items[0][price_data][product_data][description]": product.description,
    "custom_text[submit][message]": `${shop.collection}, or ask us for a delivery price${product.westAfricaOnly ? " (batteries: West Africa only)" : ""}. Delivery and installation are not included. Faulty products are replaced. No refunds for a change of mind, except where the law requires one: see our [terms](${origin}/shop/terms).`,
    "metadata[product]": product.id,
    "metadata[quantity]": String(quantity),
    "payment_intent_data[metadata][product]": product.id,
    "payment_intent_data[metadata][quantity]": String(quantity),
    "payment_intent_data[description]": `${quantity} x ${product.name}`,
  });

  const { ok, status, data } = await stripe("checkout/sessions", p);
  if (!ok || !data.url) {
    console.error("shop checkout failed", status, data?.error?.type, data?.error?.code, data?.error?.message);
    return fail("We couldn't open the payment page. Please try again.", 502);
  }
  return json({ url: data.url }, 201);
};

export const config: Config = {
  path: "/api/shop/checkout",
  method: "POST",
  rateLimit: { windowSize: 60, windowLimit: 20, aggregateBy: ["ip", "domain"] },
};
