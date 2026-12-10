import type { Config } from "@netlify/functions";
import { createHmac, timingSafeEqual } from "node:crypto";
import { db, fail, json } from "../lib/http.mts";
import { fulfilSession, markSession, type Outcome } from "../lib/fulfil.mts";

/*
 * Stripe webhook for the live shop and meter top-ups:
 *   POST https://www.enapoint.com/api/stripe/webhook
 * Events: checkout.session.completed, checkout.session.async_payment_succeeded,
 *         checkout.session.async_payment_failed, checkout.session.expired
 *
 * The body is trusted only after its Stripe-Signature checks out against
 * ENA_STRIPE_WEBHOOK_SECRET (the endpoint's whsec_ signing secret). Each event id is
 * recorded in stripe_events, so a redelivered event is acknowledged and skipped; the
 * order itself also settles with a conditional UPDATE, so two different events for
 * one session can never fulfil it twice.
 */

const TOLERANCE_S = 300;

export function verifySignature(raw: string, header: string, secret: string, now = Date.now()): boolean {
  const parts = header.split(",").map((p) => p.trim().split("="));
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v || "");
  if (!Number.isFinite(t) || !signatures.length || Math.abs(now / 1000 - t) > TOLERANCE_S) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex"));
  return signatures.some((s) => {
    const given = Buffer.from(s);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

const HANDLED = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
]);

export default async (req: Request) => {
  const secret = (process.env.ENA_STRIPE_WEBHOOK_SECRET || "").trim();
  if (!secret) {
    console.error("[stripe-webhook] ENA_STRIPE_WEBHOOK_SECRET is not set; refusing the event so Stripe retries later");
    return fail("Webhook signing secret isn't configured.", 503);
  }
  const raw = await req.text();
  if (!verifySignature(raw, req.headers.get("stripe-signature") || "", secret)) return fail("Invalid signature.", 400);

  let event: { id?: string; type?: string; data?: { object?: Record<string, any> } };
  try {
    event = JSON.parse(raw);
  } catch {
    return fail("Malformed payload.");
  }
  const type = String(event.type || "");
  const session = event.data?.object;
  if (!HANDLED.has(type) || !event.id || !session || session.object !== "checkout.session") return json({ received: true, ignored: true });

  const sql = db().sql;
  const [fresh] = await sql<{ id: string }>`
    INSERT INTO stripe_events (id, type, session_id) VALUES (${event.id}, ${type}, ${String(session.id || "")})
    ON CONFLICT (id) DO NOTHING RETURNING id`;
  if (!fresh) return json({ received: true, duplicate: true });

  let outcome: Outcome;
  try {
    if (type === "checkout.session.async_payment_failed") outcome = await markSession(session, "failed");
    else if (type === "checkout.session.expired") outcome = await markSession(session, "expired");
    else outcome = await fulfilSession(session, `webhook:${type}`);
  } catch (e) {
    // Forget the event so Stripe's retry gets a clean second attempt.
    await sql`DELETE FROM stripe_events WHERE id = ${event.id}`;
    console.error("[stripe-webhook] processing failed:", type, e instanceof Error ? e.message : e);
    return fail("Processing failed; please retry.", 500);
  }
  return json({ received: true, outcome });
};

export const config: Config = { path: "/api/stripe/webhook", method: "POST" };
