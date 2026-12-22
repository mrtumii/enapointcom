import { db } from "./http.mts";
import { autoVendReady, runCommand } from "./acrel.mts";
import { creditMeter, meterBackendConfigured, meterReadiness } from "./meter-backend.mts";
import { isPaystackTestKey, paystackSecret } from "./paystack.mts";
import { checkoutEnabled, isTestKey, onLiveSite } from "./shop.mts";

/*
 * Pricing, settlement and token issue for meter top-ups.
 * The amount a customer pays includes a 1% service charge; the rest buys units at
 * the meter's tariff. Settlement is a single conditional UPDATE, so a webhook, a
 * verify call and an operator can all race on the same order and only one wins.
 */

export const SERVICE_CHARGE_RATE = 0.01;
export const DEFAULT_TARIFF_KOBO = 28500;
export const MIN_NAIRA = 100;
export const MAX_NAIRA = 500000;

// Fixed top-up amounts offered on /meter (naira). Stripe top-ups must be one of these.
export const TOPUP_AMOUNTS = [1000, 2000, 5000, 10000, 20000];

/**
 * Who takes the money for a meter top-up. Top-ups are priced in naira, so Paystack (card,
 * bank transfer, USSD) comes first, then Stripe Checkout. "simulation" (an order staff settle by hand) exists only on
 * previews and local dev; the live site never records an unpaid order as payable.
 */
export type Provider = "stripe" | "paystack" | "simulation" | "none";
export const provider = (): Provider =>
  paystackSecret() ? "paystack" : checkoutEnabled() ? "stripe" : onLiveSite() ? "none" : "simulation";
export const simulationAllowed = () => !onLiveSite();

/** Whether a payment through this provider would take real money. */
const takesRealMoney = (via: Provider) =>
  via === "stripe" ? !isTestKey() : via === "paystack" && !isPaystackTestKey();

/** Units can reach a meter: through ENA's meter service, or Acrel's own top-up command. */
const canDeliver = () => meterBackendConfigured() || autoVendReady();

/**
 * The provider for meter top-ups. Real money is only taken once units can be sent to
 * the meter (see canDeliver); until then top-ups are "none", while the shop, which
 * doesn't depend on the meters, keeps selling.
 */
export const topupProvider = (): Provider => {
  const via = provider();
  return takesRealMoney(via) && !canDeliver() ? "none" : via;
};

/** Why units can't be sold to this meter, or "" when they can. */
export async function topupBlock(meterNumber: string, meter: { status: string; acrel_meter_sn: string | null; acrel_gateway_sn: string | null }): Promise<string> {
  if (meter.status === "rejected") return "This meter couldn't be verified, so we can't sell units to it. Please email signup@enapoint.com.";
  if (!canDeliver()) return ""; // test and simulated orders only: topupProvider() has already refused real ones
  let connected = ["verified", "linked"].includes(meter.status);
  if (connected && meterBackendConfigured()) {
    const state = await meterReadiness(meterNumber);
    if (state === "unavailable") return "We can't reach the meter service right now, so we haven't taken a payment. Please try again in a few minutes.";
    connected = state === "ready";
  } else if (connected) {
    connected = Boolean(meter.acrel_meter_sn && meter.acrel_gateway_sn);
  }
  if (!connected) {
    return "This meter isn't connected for online top-ups yet, so we haven't taken a payment. Please email signup@enapoint.com with your meter number.";
  }
  return "";
}

export function normaliseMeter(value: unknown): string {
  return typeof value === "string" ? value.replace(/[\s-]/g, "").slice(0, 40) : "";
}

export function price(amountKobo: number, tariffKoboPerKwh: number) {
  const serviceChargeKobo = Math.round(amountKobo * SERVICE_CHARGE_RATE);
  const unitsKwhMilli = Math.floor(((amountKobo - serviceChargeKobo) * 1000) / tariffKoboPerKwh);
  return { amountKobo, serviceChargeKobo, tariffKoboPerKwh, unitsKwhMilli };
}

export type OrderRow = {
  id: number; reference: string; email: string; phone: string; meter_number: string; purpose: string;
  amount_kobo: number; service_charge_kobo: number; units_kwh_milli: number; provider: string;
  provider_ref: string | null; authorization_url: string | null; status: string; created_at: string; paid_at: string | null;
  currency?: string; stripe_session_id?: string | null; metadata?: Record<string, any>;
};
export type TokenRow = { id: number; order_id: number | null; meter_number: string; token: string; units_kwh_milli: number; status: string; created_at: string; delivered_at: string | null };

export function shapeOrder(o: OrderRow) {
  return {
    reference: o.reference, meterNumber: o.meter_number, amountKobo: o.amount_kobo, serviceChargeKobo: o.service_charge_kobo,
    unitsKwhMilli: o.units_kwh_milli, currency: o.currency ?? "NGN", provider: o.provider, status: o.status, createdAt: o.created_at, paidAt: o.paid_at,
  };
}

export function shapeToken(t: TokenRow) {
  return {
    meterNumber: t.meter_number, token: t.token, unitsKwhMilli: t.units_kwh_milli, status: t.status,
    createdAt: t.created_at, deliveredAt: t.delivered_at,
  };
}

/** A 20-digit token in groups of four, the format meter keypads accept. */
function newToken(): string {
  const digits = Array.from(crypto.getRandomValues(new Uint32Array(20)), (n) => String(n % 10)).join("");
  return digits.replace(/(\d{4})(?=\d)/g, "$1-");
}

export async function logEvent(order: { id: number; reference: string } | null, source: string, event: string, payload: unknown) {
  await db().sql`
    INSERT INTO payment_events (order_id, reference, provider, event, payload)
    VALUES (${order?.id ?? null}, ${order?.reference ?? ""}, ${source}, ${event}, ${JSON.stringify(payload ?? {})}::jsonb)`;
}

/**
 * Marks a pending order paid and issues its vending token. Safe to call repeatedly:
 * only the first caller changes anything. Returns true when this call settled it.
 */
export async function settle(order: OrderRow, source: string, payload: unknown, providerRef?: string): Promise<boolean> {
  const sql = db().sql;
  const [won] = await sql<OrderRow>`
    UPDATE orders SET status = 'paid', paid_at = now(), provider_ref = COALESCE(${providerRef ?? null}, provider_ref)
    WHERE id = ${order.id} AND status IN ('pending', 'processing')
    RETURNING *`;
  if (!won) return false;
  await logEvent(won, source, "settled", payload);
  if (won.meter_number && won.units_kwh_milli > 0) {
    await sql`
      INSERT INTO vend_tokens (order_id, meter_number, token, units_kwh_milli)
      VALUES (${won.id}, ${won.meter_number}, ${newToken()}, ${won.units_kwh_milli})
      ON CONFLICT (order_id) DO NOTHING`;
    // Test and simulated orders must never put free units on a real meter, so record the delivery only.
    if (!takesRealMoney(won.provider as Provider)) await deliver(won.meter_number, true);
    else if (meterBackendConfigured()) {
      await logEvent(won, "meter-backend", "credit-started", {}); // marks the order for retryUnits()
      await sendUnits(won);
    } else if (autoVendReady()) await sendUnits(won);
  }
  return true;
}

/**
 * Sends one paid order's units to its meter and marks them delivered only once the
 * meter service (or Acrel) accepts them; otherwise they stay queued. The meter service
 * recognises an order it has already credited, so retryUnits() repeats those. Acrel's
 * own command is never repeated: one that timed out may still have reached the meter,
 * and sending it again would credit the customer twice.
 */
async function sendUnits(order: OrderRow): Promise<boolean> {
  try {
    if (meterBackendConfigured()) {
      await creditMeter(order.meter_number, { reference: order.reference, kwh: order.units_kwh_milli / 1000, amount: order.amount_kobo / 100, currency: "NGN" });
    } else {
      await sendThroughAcrel(order);
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`[units] ${order.reference} not delivered: ${message}`);
    await logEvent(order, meterBackendConfigured() ? "meter-backend" : "acrel", "auto-vend-failed", { message });
    return false;
  }
  await db().sql`
    WITH sent AS (
      UPDATE vend_tokens SET status = 'delivered', delivered_at = now()
      WHERE order_id = ${order.id} AND status = 'queued' RETURNING meter_number, units_kwh_milli
    )
    UPDATE meters m SET balance_kwh_milli = m.balance_kwh_milli + sent.units_kwh_milli
    FROM sent WHERE m.meter_number = sent.meter_number`;
  return true;
}

/**
 * Tries again to deliver paid units that are still queued. Only orders first sent to the
 * meter service qualify, so older orders staff may have credited by hand are left alone.
 */
export async function retryUnits() {
  if (!meterBackendConfigured()) return { tried: 0, delivered: 0 };
  const orders = await db().sql<OrderRow>`
    SELECT o.* FROM orders o JOIN vend_tokens t ON t.order_id = o.id
    WHERE o.status = 'paid' AND t.status = 'queued' AND o.paid_at > now() - interval '14 days'
      AND EXISTS (SELECT 1 FROM payment_events e WHERE e.order_id = o.id AND e.provider = 'meter-backend' AND e.event = 'credit-started')
    ORDER BY random() LIMIT 20`;
  const results = await Promise.all(orders.map(sendUnits));
  return { tried: orders.length, delivered: results.filter(Boolean).length };
}

async function sendThroughAcrel(order: OrderRow) {
  const sql = db().sql;
  const [m] = await sql<{ acrel_meter_sn: string | null; acrel_gateway_sn: string | null }>`
    SELECT acrel_meter_sn, acrel_gateway_sn FROM meters WHERE meter_number = ${order.meter_number} LIMIT 1`;
  if (!m?.acrel_meter_sn || !m.acrel_gateway_sn) throw new Error("The meter has no Acrel serial or gateway.");
  await runCommand(m.acrel_meter_sn, m.acrel_gateway_sn, "topup", `order:${order.reference}`, (order.amount_kobo - order.service_charge_kobo) / 100);
}

/**
 * Delivers queued tokens and credits the meter balance, returning how many were sent. With onlineOnly, only
 * meters with a live link ("linked") are served; otherwise every registered,
 * non-rejected meter is.
 */
export async function deliver(meterNumber: string | null, onlineOnly: boolean): Promise<number> {
  const sql = db().sql;
  const statuses = onlineOnly ? ["linked"] : ["linked", "verified", "pending-verification"];
  const rows = await sql<{ meter_number: string; units: number; tokens: number }>`
    WITH sent AS (
      UPDATE vend_tokens t SET status = 'delivered', delivered_at = now()
      FROM meters m
      WHERE t.status = 'queued' AND m.meter_number = t.meter_number
        AND m.status IN (SELECT jsonb_array_elements_text(${JSON.stringify(statuses)}::jsonb))
        AND (${meterNumber}::text IS NULL OR t.meter_number = ${meterNumber}::text)
      RETURNING t.meter_number, t.units_kwh_milli
    )
    SELECT meter_number, SUM(units_kwh_milli)::int AS units, COUNT(*)::int AS tokens FROM sent GROUP BY meter_number`;
  for (const r of rows) {
    await sql`UPDATE meters SET balance_kwh_milli = balance_kwh_milli + ${r.units} WHERE meter_number = ${r.meter_number}`;
  }
  return rows.reduce((total, r) => total + r.tokens, 0);
}
