import type { Config, Context } from "@netlify/functions";
import { db, fail, json, readBody, reference, text } from "../lib/http.mts";
import { logEvent, type OrderRow } from "../lib/payments.mts";
import {
  ALL_COUNTRIES, CHECKOUT_OFF_MESSAGE, MAX_QUANTITY, POLICY, WEST_AFRICA, canBuy, chargeCurrency, checkoutEnabled, createSession,
  defaultCurrency, findProduct, parseCurrency, unitMinor, type Currency,
} from "../lib/shop.mts";

// Opens a Stripe Checkout page for one catalogue product. The price is built here
// from shop.json (price_data), never taken from the browser. A pending order is
// recorded first; the signed webhook marks it paid.
export default async (req: Request, context: Context) => {
  const origin = new URL(req.url).origin;
  if (!checkoutEnabled()) return fail(CHECKOUT_OFF_MESSAGE, 503);
  const body = await readBody(req);
  const product = findProduct(text(body?.product, 60));
  if (!product) return fail("We couldn't find that product.", 404);
  if (!canBuy(product)) return fail("This product is sold by quote. Please contact sales.", 409);
  const quantity = Number(body?.quantity ?? 1);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) return fail(`Choose a quantity from 1 to ${MAX_QUANTITY}.`);

  const wanted: Currency = parseCurrency(body?.currency) ?? defaultCurrency(context.geo?.country?.code);
  const currency = chargeCurrency(product, quantity, wanted);
  const ref = reference("SHOP", 8);
  const sql = db().sql;
  const [order] = await sql<OrderRow>`
    INSERT INTO orders (reference, purpose, amount_kobo, provider, currency, metadata)
    VALUES (${ref}, 'shop', ${unitMinor(product, currency) * quantity}, 'stripe', ${currency},
            ${JSON.stringify({ product: product.id, productName: product.name, sku: product.sku, quantity, requestedCurrency: wanted })}::jsonb)
    RETURNING *`;

  const policy = POLICY.join(" ");
  const build = (c: Currency) => {
    const p = new URLSearchParams({
      mode: "payment",
      client_reference_id: ref,
      success_url: `${origin}/shop/thank-you?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/products#catalogue`,
      billing_address_collection: "required",
      "phone_number_collection[enabled]": "true",
      "line_items[0][quantity]": String(quantity),
      "line_items[0][price_data][currency]": c.toLowerCase(),
      "line_items[0][price_data][unit_amount]": String(unitMinor(product, c)),
      "line_items[0][price_data][product_data][name]": product.name,
      "line_items[0][price_data][product_data][description]": `${product.description} ${product.unit}. VAT included.`,
      "custom_text[submit][message]": `${policy} See our [terms](${origin}/shop/terms).`,
      "custom_text[shipping_address][message]": product.westAfricaOnly
        ? "Lithium batteries are delivered within West Africa only. Delivery is quoted and paid separately after your order."
        : "Delivery is quoted and paid separately after your order. About 1 week within West Africa, about 2 weeks elsewhere.",
      "metadata[kind]": "shop",
      "metadata[reference]": ref,
      "metadata[product]": product.id,
      "metadata[quantity]": String(quantity),
      "payment_intent_data[description]": `${quantity} x ${product.name} (${ref})`,
      "payment_intent_data[metadata][reference]": ref,
      "payment_intent_data[metadata][product]": product.id,
      "payment_intent_data[metadata][quantity]": String(quantity),
    });
    (product.westAfricaOnly ? WEST_AFRICA : ALL_COUNTRIES).forEach((code, i) => p.append(`shipping_address_collection[allowed_countries][${i}]`, code));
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
  await sql`
    UPDATE orders SET stripe_session_id = ${session.data.id}, provider_ref = ${session.data.id}, authorization_url = ${session.data.url},
      currency = ${session.currency}, amount_kobo = ${charge.amountMinor},
      metadata = metadata || ${JSON.stringify({ charge, ngnFallback: session.fellBack })}::jsonb
    WHERE id = ${order.id}`;
  if (session.fellBack) await logEvent(order, "stripe", "ngn-rejected-charged-usd", charge);
  return json({ url: session.data.url, reference: ref, currency: session.currency, requestedCurrency: wanted }, 201);
};

export const config: Config = {
  path: "/api/shop/checkout",
  method: "POST",
  rateLimit: { windowSize: 60, windowLimit: 20, aggregateBy: ["ip", "domain"] },
};
