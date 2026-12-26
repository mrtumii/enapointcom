import type { Config } from "@netlify/functions";
import { db, fail, json } from "../lib/http.mts";
import { fulfilPaystack } from "../lib/fulfil.mts";
import { disputed, isSupplied, refundChanged } from "../lib/disco.mts";
import { paymentReversed } from "../lib/invites.mts";
import { filledWallet, topupReversed } from "../lib/wallet.mts";
import { logEvent, type OrderRow } from "../lib/payments.mts";
import { paystackSecret, validSignature, verifyTransaction } from "../lib/paystack.mts";
import { settleReservation, type ReservationRow } from "../lib/founding50.mts";

// Paystack webhook: https://www.enapoint.com/api/payments/webhook
// Nothing in the body is trusted until its signature checks out, and the amount is then
// read back from Paystack's own API before anything is marked paid.
export default async (req: Request) => {
  if (!paystackSecret()) return fail("Online payments aren't switched on for this site.", 503);

  const raw = await req.text();
  if (!validSignature(raw, req.headers)) return fail("Invalid signature.", 401);

  let event: { event?: string; data?: Record<string, any> };
  try {
    event = JSON.parse(raw);
  } catch {
    return fail("Malformed payload.");
  }
  const data = event.data || {};
  const refund = String(event.event).startsWith("refund.");
  const dispute = ["charge.dispute.create", "charge.dispute.remind"].includes(String(event.event));
  const ref = String((dispute ? data.transaction?.reference : refund ? data.transaction_reference : data.reference) || "").slice(0, 40);
  const [order] = ref ? await db().sql<OrderRow>`SELECT * FROM orders WHERE reference = ${ref} LIMIT 1` : [];
  await logEvent(order ?? null, "paystack", `webhook:${event.event || "unknown"}`, { id: data.id, status: data.status, amount: data.amount });
  if (order && (dispute || event.event === "refund.processed")) await paymentReversed(order);
  if ((dispute || refund) && order && filledWallet(order)) {
    return (await topupReversed(order, dispute)) ? json({ received: true }) : fail("Couldn't read the refund from Paystack; please retry.", 503);
  }
  if (dispute && order && isSupplied(order)) await disputed(order);
  if (refund && order && isSupplied(order)) {
    return (await refundChanged(order)) ? json({ received: true }) : fail("Couldn't read the refund from Paystack; please retry.", 503);
  }
  if (event.event !== "charge.success") return json({ received: true });

  // Founding 50 reservations use F50- references and live in their own table.
  const [reservation] = !order && ref.startsWith("F50-")
    ? await db().sql<ReservationRow>`SELECT * FROM founding50_reservations WHERE reference = ${ref} LIMIT 1` : [];
  if (!order && !reservation) return json({ received: true });

  // An error here makes Paystack deliver the event again later.
  const tx = await verifyTransaction(ref);
  if (!tx) return fail("Couldn't confirm the payment with Paystack; please retry.", 503);
  if (tx.status !== "success") return json({ received: true });

  if (order) {
    await fulfilPaystack(order, tx, "webhook");
  } else if (Number(tx.amount) === Number(reservation.amount_minor) && tx.currency === "NGN") {
    await settleReservation(reservation.id, String(tx.id));
  } else {
    await logEvent(null, "paystack", "founding50-amount-mismatch", { reference: ref, expected: Number(reservation.amount_minor), received: tx.amount });
  }
  return json({ received: true });
};

export const config: Config = { path: ["/api/payments/webhook", "/api/v1/payments/webhook"], method: "POST" };
