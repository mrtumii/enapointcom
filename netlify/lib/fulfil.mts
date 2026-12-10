import { db } from "./http.mts";
import { logEvent, settle, type OrderRow, type TokenRow } from "./payments.mts";
import { findProduct } from "./shop.mts";
import { receipt, sendEmail } from "./email.mts";
import { announce, spokenAmount } from "./soundbox.mts";
import { acrelConfigured, runCommand } from "./acrel.mts";

/*
 * Turns a paid Stripe Checkout Session into a fulfilled order. Called by the signed
 * webhook and, as a fallback, by the return pages after asking Stripe directly.
 *
 * Every step is idempotent: the order moves to "paid" with one conditional UPDATE,
 * and only the caller that wins that UPDATE decrements stock, issues units, sends
 * the receipt and queues the soundbox announcement.
 */

type Session = Record<string, any>;
export type Outcome = "fulfilled" | "already-paid" | "processing" | "failed" | "expired" | "ignored" | "unknown-order" | "mismatch";

const money = (minor: number, currency: string) =>
  (minor / 100).toLocaleString("en-US", { style: "currency", currency, currencyDisplay: currency === "NGN" ? "narrowSymbol" : "symbol", maximumFractionDigits: 2 });

function customer(session: Session) {
  const d = session.customer_details || {};
  const ship = session.collected_information?.shipping_details || session.shipping_details || null;
  return {
    name: String(ship?.name || d.name || "").slice(0, 200),
    email: String(d.email || session.customer_email || "").slice(0, 200),
    phone: String(d.phone || "").slice(0, 40),
    shipping: ship ? { name: ship.name ?? "", address: ship.address ?? null } : null,
  };
}

async function findOrder(session: Session) {
  const ref = String(session.client_reference_id || session.metadata?.reference || "").slice(0, 40);
  if (!ref) return null;
  const [order] = await db().sql<OrderRow>`SELECT * FROM orders WHERE reference = ${ref} LIMIT 1`;
  return order ?? null;
}

const addressLine = (a: any) => (a ? [a.line1, a.line2, a.city, a.state, a.postal_code, a.country].filter(Boolean).join(", ") : "");

export async function markSession(session: Session, status: "failed" | "expired") {
  const order = await findOrder(session);
  if (!order) return "unknown-order" as Outcome;
  await db().sql`UPDATE orders SET status = ${status} WHERE id = ${order.id} AND status IN ('pending', 'processing')`;
  await logEvent(order, "stripe", `session-${status}`, { session: session.id });
  return status as Outcome;
}

export async function fulfilSession(session: Session, via: string): Promise<Outcome> {
  const sql = db().sql;
  const order = await findOrder(session);
  if (!order) {
    await logEvent(null, "stripe", "unknown-session", { session: session.id, reference: session.client_reference_id ?? null });
    return "unknown-order";
  }
  if (order.provider !== "stripe" || (order.stripe_session_id && order.stripe_session_id !== session.id)) {
    await logEvent(order, "stripe", "session-mismatch", { session: session.id });
    return "mismatch";
  }
  const charge = (order.metadata?.charge ?? {}) as { currency?: string; amountMinor?: number };
  const currency = String(session.currency || "").toUpperCase();
  if (Number(session.amount_total) !== Number(charge.amountMinor) || currency !== charge.currency) {
    await logEvent(order, "stripe", "amount-mismatch", { expected: charge, received: { amount: session.amount_total, currency } });
    return "mismatch";
  }
  if (order.status === "paid") return "already-paid";

  const paid = session.payment_status === "paid" || session.payment_status === "no_payment_required";
  if (!paid) {
    // Completed but the money hasn't cleared yet (bank debits etc.): wait for async_payment_succeeded.
    if (session.status === "complete") {
      await sql`UPDATE orders SET status = 'processing' WHERE id = ${order.id} AND status = 'pending'`;
      return "processing";
    }
    return "ignored";
  }

  const who = customer(session);
  const paymentRef = String(session.payment_intent?.id ?? session.payment_intent ?? session.id);
  const details = { customer: who, stripe: { session: session.id, paymentIntent: paymentRef, via } };
  let won = false;

  if (order.purpose === "meter-topup") {
    won = await settle(order, "stripe", { via, session: session.id }, paymentRef);
    if (won) await sql`UPDATE orders SET metadata = metadata || ${JSON.stringify(details)}::jsonb WHERE id = ${order.id}`;
  } else {
    const [row] = await sql<OrderRow>`
      UPDATE orders SET status = 'paid', paid_at = now(), provider_ref = ${paymentRef},
        email = COALESCE(NULLIF(${who.email}, ''), email), phone = COALESCE(NULLIF(${who.phone}, ''), phone),
        metadata = metadata || ${JSON.stringify(details)}::jsonb
      WHERE id = ${order.id} AND status IN ('pending', 'processing')
      RETURNING *`;
    won = Boolean(row);
    if (won) await logEvent(order, "stripe", "settled", { via, session: session.id });
  }
  if (!won) return "already-paid";

  const amountMinor = Number(charge.amountMinor);
  const meta = order.metadata ?? {};

  if (order.purpose === "meter-topup") {
    await pushToAcrel(order);
    const [token] = await sql<TokenRow>`SELECT * FROM vend_tokens WHERE order_id = ${order.id} LIMIT 1`;
    const naira = order.amount_kobo / 100;
    const { html, text } = receipt("Your electricity top-up is paid", [
      ["Reference", order.reference],
      ["Meter", order.meter_number],
      ["Top-up", `₦${naira.toLocaleString("en-NG")}`],
      ["Charged", money(amountMinor, currency)],
      ["Service charge", `₦${(order.service_charge_kobo / 100).toLocaleString("en-NG")}`],
      ["Units", `${(order.units_kwh_milli / 1000).toFixed(1)} kWh`],
      ...(token ? ([["Backup token", token.token]] as [string, string][]) : []),
    ], [
      "Units are pushed to your meter automatically when it is online. If the meter is offline, the credit is queued and the backup token above can be keyed in.",
      "Top-ups are not refundable.",
    ]);
    await sendEmail(who.email || order.email, `ENA top-up receipt ${order.reference}`, html, text);
    await announce(order.id, {
      text: `Payment received. ${spokenAmount(amountMinor, currency)} for meter ${order.meter_number}.`,
      kind: "meter-topup", amount: amountMinor / 100, currency, amountMinor, meter: order.meter_number, product: null, quantity: null, reference: order.reference,
    });
    return "fulfilled";
  }

  // Shop order: take the units out of stock, then send the receipt.
  const product = findProduct(String(meta.product || ""));
  const quantity = Number(meta.quantity) || 1;
  if (product?.sku) {
    const [stock] = await sql<{ quantity: number }>`SELECT quantity FROM stock_items WHERE sku = ${product.sku}`;
    await sql`UPDATE stock_items SET quantity = GREATEST(quantity - ${quantity}, 0), updated_at = now() WHERE sku = ${product.sku}`;
    if (!stock || stock.quantity < quantity) {
      await logEvent(order, "stripe", "oversold", { sku: product.sku, onHand: stock?.quantity ?? null, ordered: quantity });
    }
  }
  const name = product?.name || String(meta.productName || "ENA product");
  const { html, text } = receipt("Thank you for your order", [
    ["Order reference", order.reference],
    ["Item", `${quantity} × ${name}`],
    ["Paid", money(amountMinor, currency)],
    ["Name", who.name],
    ["Phone", who.phone],
    ["Deliver to", addressLine(who.shipping?.address)],
  ], [
    "Prices include Nigerian VAT. Delivery is paid by you and quoted separately: our team will contact you with the delivery price before dispatch.",
    "Delivery takes about 1 week within West Africa and about 2 weeks outside West Africa, including Europe. Lithium batteries are delivered within West Africa only.",
    "No refunds. Faulty items are replaced.",
  ]);
  await sendEmail(who.email || order.email, `ENA order ${order.reference}`, html, text);
  await announce(order.id, {
    text: `Payment received. ${spokenAmount(amountMinor, currency)} for ${quantity} ${name}.`,
    kind: "shop", amount: amountMinor / 100, currency, amountMinor, meter: null, product: name, quantity, reference: order.reference,
  });
  return "fulfilled";
}

/**
 * Optionally credits the meter through Acrel's cloud as well as on enapoint.com.
 * Off unless ACREL_AUTO_VEND=true, because Acrel's top-up method name differs per
 * tenant (ACREL_VEND_METHOD) and must be confirmed before money is pushed to meters.
 */
async function pushToAcrel(order: OrderRow) {
  if ((process.env.ACREL_AUTO_VEND || "").trim() !== "true" || !acrelConfigured()) return;
  const [m] = await db().sql<{ acrel_meter_sn: string | null; acrel_gateway_sn: string | null }>`
    SELECT acrel_meter_sn, acrel_gateway_sn FROM meters WHERE meter_number = ${order.meter_number} LIMIT 1`;
  if (!m?.acrel_meter_sn || !m.acrel_gateway_sn) return;
  try {
    await runCommand(m.acrel_meter_sn, m.acrel_gateway_sn, "topup", `stripe:${order.reference}`, (order.amount_kobo - order.service_charge_kobo) / 100);
  } catch (e) {
    await logEvent(order, "acrel", "auto-vend-failed", { message: e instanceof Error ? e.message : String(e) });
  }
}
