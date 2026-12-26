import type { Config, Context } from "@netlify/functions";
import { db, fail, json } from "../lib/http.mts";
import { shapeOrder, shapeToken, type OrderRow, type TokenRow } from "../lib/payments.mts";
import { askProvider } from "../lib/fulfil.mts";
import { isSupplied, shapeSupply, supply } from "../lib/disco.mts";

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

  // Ask Stripe or Paystack directly rather than trusting the redirect back to us.
  const declined = await askProvider(found.order, "verify");
  found = (await load(ref))!;

  // A Disco token or bill the supplier hasn't confirmed yet: ask again while the customer is looking.
  const supplied = isSupplied(found.order);
  if (supplied && found.order.status === "paid") {
    await supply(found.order).catch((e) => console.error("disco supply:", e instanceof Error ? e.message : e));
    found = (await load(ref))!;
  }

  return json({
    ...(supplied ? { [found.order.purpose === "bill" ? "bill" : "disco"]: shapeSupply(found.order) } : {}),
    status: declined && found.order.status === "pending" ? "failed" : found.order.status,
    order: shapeOrder(found.order),
    token: found.token ? shapeToken(found.token) : null,
  });
};

export const config: Config = {
  path: ["/api/payments/verify/:reference", "/api/v1/payments/verify/:reference"],
  method: "GET",
};
