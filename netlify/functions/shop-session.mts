import type { Config, Context } from "@netlify/functions";
import { db, fail, json } from "../lib/http.mts";
import { fulfilSession, orderLines } from "../lib/fulfil.mts";
import { findProduct, shopKey, stripe } from "../lib/shop.mts";

// Tells the thank-you page whether Stripe has the money. If the webhook hasn't
// arrived yet, a paid session is fulfilled here (idempotently). No personal details
// are returned.
export default async (_req: Request, context: Context) => {
  const id = String(context.params?.id || "");
  if (!shopKey() || !/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(id)) return fail("We couldn't find that payment.", 404);
  const { ok, status, data } = await stripe(`checkout/sessions/${id}`);
  if (!ok) return status === 404 ? fail("We couldn't find that payment.", 404) : fail("Stripe didn't answer.", 502);
  if (data.metadata?.kind !== "shop" && !findProduct(String(data.metadata?.product || ""))) return fail("We couldn't find that payment.", 404);

  const paid = data.payment_status === "paid";
  if (paid) {
    try {
      await fulfilSession(data, "thank-you-page");
    } catch (e) {
      console.error("shop-session fulfil failed:", e instanceof Error ? e.message : e);
    }
  }
  const [order] = await db().sql<{ reference: string; metadata: Record<string, any> }>`SELECT reference, metadata FROM orders WHERE stripe_session_id = ${id} LIMIT 1`;
  if (!order) return fail("We couldn't find that payment.", 404);
  const items = orderLines(order.metadata ?? {}).map((l) => ({ name: l.name, quantity: l.quantity }));
  return json({
    paid,
    complete: data.status === "complete",
    reference: order.reference,
    items,
    product: items[0]?.name ?? "",
    quantity: items[0]?.quantity ?? 1,
    totalMinor: data.amount_total,
    currency: String(data.currency || "usd").toUpperCase(),
  });
};

export const config: Config = {
  path: "/api/shop/session/:id",
  method: "GET",
  rateLimit: { windowSize: 60, windowLimit: 60, aggregateBy: ["ip", "domain"] },
};
