import { createHmac } from "node:crypto";
import { sameSecret } from "./auth.mts";
import { onLiveSite } from "./shop.mts";

/*
 * Paystack: naira payments for meter top-ups, shop orders and the Founding 50.
 *   PAYSTACK_SECRET_KEY      sk_live_… on the live site, sk_test_… on previews and local dev
 *   PAYSTACK_WEBHOOK_SECRET  whsec_… signing secret (optional while the secret key exists, recommended)
 * Webhook URL to set in the Paystack dashboard: https://www.enapoint.com/api/payments/webhook
 */

// Only a secret key counts, so a public key or a signing secret saved here by mistake switches nothing on.
const rawKey = () => {
  const key = (process.env.PAYSTACK_SECRET_KEY || "").trim();
  return /^sk_(live|test)_/.test(key) ? key : "";
};
export const isPaystackTestKey = () => rawKey().startsWith("sk_test_");

// As with Stripe: a live key works only on the live site, a test key only elsewhere.
export const paystackSecret = () => (isPaystackTestKey() === onLiveSite() ? "" : rawKey());

export type PaystackTx = {
  id?: number | string; status?: string; reference?: string; amount?: number; currency?: string;
  channel?: string; paid_at?: string; customer?: { email?: string };
};

async function call(path: string, body?: unknown) {
  const res = await fetch(`https://api.paystack.co/${path}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${paystackSecret()}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const data = res ? await res.json().catch(() => null) : null;
  return { ok: Boolean(res?.ok && data?.status), status: res?.status ?? 0, message: String(data?.message ?? ""), data: data?.data };
}

/** Opens a Paystack payment page. Amounts are in kobo. */
export async function initialize(input: { email: string; amountKobo: number; reference: string; callbackUrl: string; metadata: Record<string, unknown> }) {
  const r = await call("transaction/initialize", {
    email: input.email, amount: input.amountKobo, currency: "NGN", reference: input.reference,
    callback_url: input.callbackUrl, metadata: input.metadata,
  });
  return { ...r, url: r.ok ? String(r.data?.authorization_url || "") : "" };
}

/** Asks Paystack for the transaction, or null when it can't be read just now. */
export async function verifyTransaction(reference: string): Promise<PaystackTx | null> {
  const r = await call(`transaction/verify/${encodeURIComponent(reference)}`);
  return r.ok ? r.data : null;
}

export type Refund = { id?: number | string; status?: string; transaction?: number | string | { id?: number | string }; amount?: number | string };

/** Every refund of one transaction, newest answer from Paystack, or null when it can't be read just now. */
export async function listRefunds(transactionId: string): Promise<Refund[] | null> {
  const r = await call(`refund?transaction=${encodeURIComponent(transactionId)}`);
  if (!r.ok || !Array.isArray(r.data)) return null;
  const about = (x: Refund) => String(typeof x.transaction === "object" ? x.transaction?.id : x.transaction);
  return r.data.filter((x: Refund) => about(x) === transactionId);
}

/** Sends the whole payment back. Paystack accepts each reference once, so asking twice can't pay twice. */
export const createRefund = (o: { transactionId: string; reference: string; amountKobo: number; note: string }) =>
  call("refund", { transaction: o.transactionId, reference: o.reference, amount: o.amountKobo, currency: "NGN", merchant_note: o.note });

const TOLERANCE_S = 300;

/**
 * Checks a webhook's signature over the raw body.
 * Current scheme: `Paystack-Signature: t=<unix>,v1=<key id>:<hex>`, an HMAC-SHA512 of `${t}.${raw}` with the
 * whsec_ signing secret; several v1 values appear while a secret is being rotated.
 * Older scheme: `X-Paystack-Signature`, an HMAC-SHA512 of the raw body with the secret key. It has no timestamp,
 * so it is accepted only until PAYSTACK_WEBHOOK_SECRET is set.
 */
export function validSignature(raw: string, headers: Headers, now = Date.now()): boolean {
  const signingSecret = (process.env.PAYSTACK_WEBHOOK_SECRET || "").trim();
  if (signingSecret) {
    const parts = (headers.get("paystack-signature") || "").split(",").map((p) => p.trim());
    const t = parts.find((p) => p.startsWith("t="))?.slice(2) ?? "";
    if (!/^\d+$/.test(t) || Math.abs(now / 1000 - Number(t)) > TOLERANCE_S) return false;
    const expected = createHmac("sha512", signingSecret).update(`${t}.${raw}`).digest("hex");
    return parts.filter((p) => p.startsWith("v1=")).some((p) => sameSecret(p.slice(3).split(":").pop() || "", expected));
  }
  const given = headers.get("x-paystack-signature") || "";
  const secret = paystackSecret();
  return Boolean(given && secret) && sameSecret(given, createHmac("sha512", secret).update(raw).digest("hex"));
}
