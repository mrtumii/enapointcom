import type { Config, Context } from "@netlify/functions";
import { db, fail, json } from "../lib/http.mts";
import { paystackSecret, verifyTransaction } from "../lib/paystack.mts";
import { settleReservation, stripeSecret, type ReservationRow } from "../lib/founding50.mts";

const load = async (ref: string) =>
  (await db().sql<ReservationRow>`SELECT * FROM founding50_reservations WHERE reference = ${ref} LIMIT 1`)[0];

// Confirms a payment with the provider directly instead of trusting the redirect back.
export default async (_req: Request, context: Context) => {
  const ref = String(context.params?.reference || "").slice(0, 40);
  let r = await load(ref);
  if (!r) return fail("We couldn't find that reservation reference.", 404);
  const expected = Number(r.amount_minor);

  if (r.status === "pending" && r.provider === "paystack" && paystackSecret()) {
    // Only a success closes the reservation: "abandoned" and "failed" can still become a payment on the same reference.
    const tx = await verifyTransaction(ref);
    if (tx?.status === "success" && Number(tx.amount) === expected && tx.currency === "NGN") await settleReservation(r.id, String(tx.id));
    r = await load(ref);
  } else if (r.status === "pending" && r.provider === "stripe" && r.provider_ref && stripeSecret()) {
    const res = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(r.provider_ref)}`, {
      headers: { authorization: `Bearer ${stripeSecret()}` },
    }).catch(() => null);
    const s = res?.ok ? await res.json().catch(() => null) : null;
    if (s?.payment_status === "paid" && Number(s.amount_total) === expected && String(s.currency).toUpperCase() === r.currency) {
      await settleReservation(r.id, String(s.payment_intent || s.id));
    }
    r = await load(ref);
  }

  return json({ reference: r.reference, status: r.status, provider: r.provider, currency: r.currency, amountMinor: Number(r.amount_minor), plan: r.plan });
};

export const config: Config = { path: "/api/founding50/verify/:reference", method: "GET" };
