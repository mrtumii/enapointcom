import type { Config } from "@netlify/functions";
import { guardAdmin } from "../lib/auth.mts";
import { billFees } from "../lib/bills.mts";
import { accountOf, approveRefund, backToWallet, discoEnabled, discoFee, recheck, refundWantsStaff, supplyOf } from "../lib/disco.mts";
import { db, fail, json, readBody, text } from "../lib/http.mts";
import type { OrderRow } from "../lib/payments.mts";
import { isPaystackTestKey, paystackSecret } from "../lib/paystack.mts";
import { vtpassConfigured, vtpassLive, walletBalance } from "../lib/vtpass.mts";

const REPLIES = {
  delivered: "It has been delivered.",
  trying: "Nothing was sold the last time, so the site is trying again.",
  unknown: "VTpass still can't say whether it sold this. Contact VTpass with the request number in the email before doing anything else.",
  "refund-due": "Nothing was sold. The refund is waiting for you to approve it.",
  refunding: "Approved. The money is going back to the customer through Paystack.",
  disputed: "The customer's bank has a dispute on this payment, so nothing was sent. Settle it in Paystack. If a refund is still owed, send it there; the order updates by itself.",
  partly: "Part of this payment was already sent back in Paystack, so the site sent nothing more. Send the rest there; the order updates by itself.",
  later: "Paystack didn't answer, so nothing was sent. Try again in a few minutes.",
  refused: "The supplier is off, or this order was paid in the other mode (test or real), so nothing was done.",
};

// The console's "Tokens and bills" page: what is set up, the VTpass wallet, and orders that need help.
// Says whether each key is set, never what it is.
export default async (req: Request) => {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const sql = db().sql;

  if (req.method === "POST") {
    const body = await readBody(req);
    const ref = text(body?.reference, 40);
    const [order] = await sql<OrderRow>`SELECT * FROM orders WHERE reference = ${ref} AND purpose IN ('disco-token', 'bill') LIMIT 1`;
    if (!order) return fail("We couldn't find that order.", 404);
    const refund = body?.action === "approve-refund";
    const result = refund ? await approveRefund(order) : await recheck(order);
    const [{ after }] = await sql<{ after: string | null }>`SELECT CASE WHEN metadata->'disco'->>'state' = 'refunded' AND (provider = 'wallet' OR metadata->>'refundTo' = 'wallet') THEN 'wallet' END AS after FROM orders WHERE id = ${order.id}`;
    return json({ ok: result === "delivered" || result === (refund ? "refunding" : "trying"), reply: refund && after === "wallet" ? "Approved. The money is back in the customer's wallet." : REPLIES[result] });
  }

  const fee = discoFee(), fees = billFees();
  const connected = vtpassConfigured();
  const balance = connected ? await walletBalance() : null;
  const paystack = Boolean(paystackSecret());
  const mode = (live: boolean) => (live ? "real" : "test");
  const matching = paystack && connected && vtpassLive() === !isPaystackTestKey();
  const orders = await sql<OrderRow>`
    SELECT * FROM orders WHERE purpose IN ('disco-token', 'bill') AND status = 'paid'
    ORDER BY (metadata->'disco'->>'state' IN ('stuck', 'refund-due') OR (metadata->'disco'->>'state' = 'refunding' AND metadata->'disco'->>'refund' IN ('blocked', 'failed', 'needs-attention'))) DESC, paid_at DESC LIMIT 50`;

  return json({
    on: discoEnabled(),
    live: vtpassLive(),
    checks: [
      { name: "Paystack", ok: paystack, detail: paystack ? `Key set (${mode(!isPaystackTestKey())} money)` : "Add PAYSTACK_SECRET_KEY in Netlify" },
      { name: "VTpass keys", ok: connected, detail: connected ? `Keys set (${mode(vtpassLive())} account)` : "Add VTPASS_API_KEY, VTPASS_PUBLIC_KEY and VTPASS_SECRET_KEY in Netlify. The live site also needs VTPASS_LIVE = true" },
      { name: "Test and real money", ok: matching, detail: matching ? "Paystack and VTpass match" : "Paystack and VTpass must both be test, or both be real" },
      { name: "Your fee", ok: fee !== null, detail: fee !== null ? `₦${fee} per purchase` : "Add DISCO_FEE_NAIRA in Netlify, a plain number" },
      { name: "Airtime, data, TV and other bills", ok: Object.keys(fees).length > 0, detail: Object.entries(fees).map(([k, n]) => `${k} ₦${n}`).join(", ") || "Add BILLS_FEES in Netlify, for example: airtime=0, data=0, tv=100" },
      { name: "VTpass wallet", ok: balance !== null && balance > 0, detail: balance !== null ? `₦${balance.toLocaleString("en-NG", { maximumFractionDigits: 2 })}` : connected ? "VTpass didn't answer. Check the keys" : "Shows once the keys are set" },
    ],
    orders: orders.map((o) => ({
      reference: o.reference, paidAt: o.paid_at, email: o.email, meterNumber: accountOf(o), amountKobo: o.amount_kobo,
      disco: supplyOf(o).name, toWallet: backToWallet(o), state: refundWantsStaff(supplyOf(o)) ? "refund-help" : supplyOf(o).state,
    })),
  });
};

export const config: Config = { path: "/api/admin/disco", method: ["GET", "POST"] };
