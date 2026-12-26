import type { Config, Context } from "@netlify/functions";
import { db, fail, json } from "../lib/http.mts";
import { shapeOrder, shapeToken, type OrderRow, type TokenRow } from "../lib/payments.mts";
import { fulfilPaystack, fulfilSession } from "../lib/fulfil.mts";
import { isSupplied, shapeSupply, supply } from "../lib/disco.mts";
import { paystackSecret, verifyTransaction } from "../lib/paystack.mts";
import { shopKey, stripe } from "../lib/shop.mts";

async function load(ref: string) {
  const sql = db().sql;
  const [order] = await sql<OrderRow>`SELECT * FROM orders WHERE reference = ${ref} LIMIT 1`;
  if (!order) return null;
  const [token] = await sql<TokenRow>`SELECT * FROM vend_tokens WHERE order_id = ${order.id} LIMIT 1`;
  return { order, token };
}

export default async (_req: Request, context: Context) => {
  const ref = String(context.params?.reference || "").slice(0, 40);
  let found = await load(ref);
  if (!found) return fail("We couldn't find that payment reference.", 404);

  // Stripe: ask for the Checkout Session rather than trusting the redirect back to us.
  const sessionId = found.order.stripe_session_id;
  if (["pending", "processing"].includes(found.order.status) && found.order.provider === "stripe" && sessionId && shopKey()) {
    const { ok, data } = await stripe(`checkout/sessions/${encodeURIComponent(sessionId)}`);
    if (ok && data.payment_status === "paid") {
      await fulfilSession(data, "verify").catch((e) => console.error("verify fulfil failed:", e instanceof Error ? e.message : e));
      found = (await load(ref))!;
    } else if (ok && data.status === "expired") {
      await db().sql`UPDATE orders SET status = 'expired' WHERE id = ${found.order.id} AND status = 'pending'`;
      found = (await load(ref))!;
    }
  }

  // Ask Paystack directly rather than trusting the redirect back to us. Paystack reports "abandoned" while the
  // customer is still on its page and "failed" after a declined card, and either can still turn into a success on
  // the same reference, so neither closes the order: a late payment must always find it open.
  let declined = false;
  if (found.order.status === "pending" && found.order.provider === "paystack" && paystackSecret()) {
    const tx = await verifyTransaction(ref);
    if (tx?.status === "success") {
      await fulfilPaystack(found.order, tx, "verify").catch((e) => console.error("verify fulfil failed:", e instanceof Error ? e.message : e));
      found = (await load(ref))!;
    } else {
      declined = tx?.status === "failed" || tx?.status === "reversed";
    }
  }

  // A Disco token or bill the supplier hasn't confirmed yet: ask again while the customer is looking.
  const supplied = isSupplied(found.order);
  if (supplied && found.order.status === "paid") {
    await supply(found.order).catch((e) => console.error("disco supply:", e instanceof Error ? e.message : e));
    found = (await load(ref))!;
  }

  return json({
    ...(found.order.purpose === "wallet-topup" ? { wallet: true } : {}),
    ...(supplied ? { [found.order.purpose === "bill" ? "bill" : "disco"]: shapeSupply(found.order) } : {}),
    status: declined ? "failed" : found.order.status,
    order: shapeOrder(found.order),
    token: found.token ? shapeToken(found.token) : null,
  });
};

export const config: Config = {
  path: ["/api/payments/verify/:reference", "/api/v1/payments/verify/:reference"],
  method: "GET",
};
