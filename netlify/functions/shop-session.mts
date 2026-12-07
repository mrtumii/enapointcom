import type { Config, Context } from "@netlify/functions";
import { fail, json } from "../lib/http.mts";
import { findProduct, shopKey, stripe } from "../lib/shop.mts";

// Tells the thank-you page whether Stripe has the money. Returns no personal details.
export default async (_req: Request, context: Context) => {
  const id = String(context.params?.id || "");
  if (!shopKey() || !/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(id)) return fail("We couldn't find that payment.", 404);
  const { ok, status, data } = await stripe(`checkout/sessions/${id}`);
  if (!ok) return status === 404 ? fail("We couldn't find that payment.", 404) : fail("Stripe didn't answer.", 502);
  const product = findProduct(String(data.metadata?.product || ""));
  if (!product) return fail("We couldn't find that payment.", 404);
  return json({
    paid: data.payment_status === "paid",
    complete: data.status === "complete",
    product: product.name,
    quantity: Number(data.metadata.quantity) || 1,
    totalCents: data.amount_total,
  });
};

export const config: Config = {
  path: "/api/shop/session/:id",
  method: "GET",
  rateLimit: { windowSize: 60, windowLimit: 60, aggregateBy: ["ip", "domain"] },
};
