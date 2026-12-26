import { db } from "./http.mts";
import type { OrderRow } from "./payments.mts";
import { isPaystackTestKey } from "./paystack.mts";

/*
 * The only code that writes the wallet's money log. Each function is one SQL statement, so the log and the order
 * always change together or not at all. The balance is kept by the database: see the create_wallet migration.
 */

/** Test money and real money are never in one wallet. */
export const liveMoney = () => !isPaystackTestKey();

/** Whether the database refused because the wallet holds too little or is frozen. */
const refused = (e: unknown) => (e as { code?: string })?.code === "23514";

export async function walletOf(accountId: number | string): Promise<{ kobo: number; frozen: boolean; used: boolean }> {
  const [row] = await db().sql<{ balance_kobo: string | number; frozen: string }>`SELECT balance_kobo, frozen FROM wallets WHERE account_id = ${accountId} AND live = ${liveMoney()}`;
  return { kobo: Number(row?.balance_kobo ?? 0), frozen: Boolean(row?.frozen), used: Boolean(row) };
}

/** A top-up Paystack has confirmed: the order is paid and the money is in the wallet. True for the one caller that did it. */
export async function creditTopup(order: OrderRow, details: Record<string, unknown>, paymentRef: string): Promise<boolean> {
  const rows = await db().sql`
    WITH o AS (
      UPDATE orders SET status = 'paid', paid_at = now(), provider_ref = ${paymentRef}, metadata = metadata || ${JSON.stringify(details)}::jsonb
      WHERE id = ${order.id} AND purpose = 'wallet-topup' AND status IN ('pending', 'processing') RETURNING *)
    INSERT INTO wallet_entries (account_id, live, kobo, kind, order_id, key)
    SELECT (o.metadata->>'buyer')::bigint, (o.metadata->>'live')::boolean, o.amount_kobo, 'topup', o.id, 'topup/' || o.reference FROM o
    RETURNING id`;
  return rows.length > 0;
}

/**
 * Pays a waiting order from the wallet. The order comes back when this call paid it, "already" when an earlier one
 * did, and "short" when the wallet holds too little or is frozen. The card of the last top-up goes with it, for the invite rules.
 */
export async function spend(order: OrderRow, accountId: number | string): Promise<OrderRow | "already" | "short"> {
  try {
    const [row] = await db().sql<OrderRow>`
      WITH e AS (
        INSERT INTO wallet_entries (account_id, live, kobo, kind, order_id, key)
        SELECT ${accountId}::bigint, (o.metadata->>'live')::boolean, -o.amount_kobo, 'spend', o.id, 'spend/' || o.reference FROM orders o
        WHERE o.id = ${order.id} AND o.status = 'pending' AND o.provider = 'wallet' AND (o.metadata->>'live')::boolean = ${liveMoney()}::boolean
        FOR UPDATE
        ON CONFLICT (key) DO NOTHING RETURNING order_id),
      card AS (
        SELECT jsonb_build_object('paystack', jsonb_build_object('card', t.metadata->'paystack'->'card')) AS found FROM wallet_entries w JOIN orders t ON t.id = w.order_id
        WHERE w.account_id = ${accountId}::bigint AND w.kind = 'topup' AND t.metadata->'paystack'->>'card' IS NOT NULL ORDER BY w.id DESC LIMIT 1)
      UPDATE orders SET status = 'paid', paid_at = now(), metadata = jsonb_set(metadata, '{disco,state}', '"queued"') || COALESCE((SELECT found FROM card), '{}'::jsonb)
      FROM e WHERE orders.id = e.order_id RETURNING orders.*`;
    return row ?? "already";
  } catch (e) {
    if (refused(e)) return "short";
    throw e;
  }
}

/** Puts the whole payment of an undelivered order in the buyer's wallet, once. Only after a person approved the refund. */
export async function refundToWallet(order: OrderRow): Promise<boolean> {
  const rows = await db().sql`
    WITH o AS (
      UPDATE orders SET metadata = jsonb_set(metadata, '{disco}', (metadata->'disco') || '{"state":"refunded","refundTold":true}'::jsonb)
      WHERE id = ${order.id} AND status = 'paid' AND metadata->'disco'->>'state' = 'refund-due' AND metadata->>'buyer' IS NOT NULL
        AND (provider = 'wallet' OR metadata->>'refundTo' = 'wallet') AND metadata->>'disputed' IS NULL RETURNING *)
    INSERT INTO wallet_entries (account_id, live, kobo, kind, order_id, key)
    SELECT (o.metadata->>'buyer')::bigint, (o.metadata->>'live')::boolean, o.amount_kobo, 'refund', o.id, 'refund/' || o.reference FROM o
    RETURNING id`;
  return rows.length > 0;
}

export type Part = { order: number; kobo: number };
/** What can still go back to each payment that filled this wallet, newest first, and what already went back outside it. */
export async function sourcesOf(accountId: number | string): Promise<(Part & { back: number })[]> {
  const rows = await db().sql<{ order_id: number; kobo: string | number; back: string | number | null }>`
    SELECT e.order_id, o.metadata->>'takenBack' AS back, sum(e.kobo) - COALESCE((o.metadata->>'takenBack')::bigint, 0)
      - COALESCE((SELECT sum(w.kobo) FROM wallet_withdrawals w WHERE w.order_id = e.order_id AND w.state <> 'returned'), 0) AS kobo
    FROM wallet_entries e JOIN orders o ON o.id = e.order_id
    WHERE e.account_id = ${accountId} AND e.live = ${liveMoney()} AND e.kind IN ('topup', 'refund') AND o.provider = 'paystack'
    GROUP BY e.order_id, o.metadata ORDER BY e.order_id DESC`;
  return rows.map((r) => ({ order: r.order_id, kobo: Number(r.kobo), back: Number(r.back ?? 0) })).filter((r) => r.kobo > 0);
}

/** Takes money out of the wallet and notes where it has to go. Nothing is sent here. False when the wallet holds too little or is frozen. */
export async function askWithdrawal(accountId: number | string, parts: Part[]): Promise<boolean> {
  try {
    const rows = await db().sql`
      WITH w AS (
        INSERT INTO wallet_withdrawals (account_id, live, order_id, kobo)
        SELECT ${accountId}::bigint, ${liveMoney()}::boolean, (p->>'order')::int, (p->>'kobo')::bigint FROM jsonb_array_elements(${JSON.stringify(parts)}::jsonb) AS p RETURNING *)
      INSERT INTO wallet_entries (account_id, live, kobo, kind, order_id, key)
      SELECT w.account_id, w.live, -w.kobo, 'withdraw', w.order_id, 'withdraw/' || w.id FROM w RETURNING id`;
    return rows.length > 0;
  } catch (e) {
    if (refused(e)) return false;
    throw e;
  }
}

/** A withdrawal that didn't go: the money is in the wallet again. */
export async function returnWithdrawal(id: number | string): Promise<boolean> {
  const rows = await db().sql`
    WITH w AS (UPDATE wallet_withdrawals SET state = 'returned', changed_at = now() WHERE id = ${id} AND state IN ('waiting', 'help') RETURNING *)
    INSERT INTO wallet_entries (account_id, live, kobo, kind, order_id, key)
    SELECT w.account_id, w.live, w.kobo, 'return', w.order_id, 'return/' || w.id FROM w RETURNING id`;
  return rows.length > 0;
}

/** Whether something this wallet paid for may still send money back into it. */
export async function awaitsRefund(accountId: number | string): Promise<boolean> {
  return (await db().sql`
    SELECT 1 FROM orders WHERE metadata->>'buyer' = ${String(accountId)}::text AND status = 'paid' AND provider = 'wallet'
      AND COALESCE(metadata->'disco'->>'state', '') NOT IN ('delivered', 'refunded') LIMIT 1`).length > 0;
}

/**
 * Money of one payment went back to the customer outside the wallet, so it leaves the wallet too, as far as it is still there.
 * Only for a frozen wallet, and not while a withdrawal of the same payment is open. The order remembers how much went back
 * in all ("takenBack"), so it can't be withdrawn again. Returns what left the wallet, or null when nothing was done.
 */
export async function removeReversed(accountId: number | string, orderId: number, kobo: number, before: number): Promise<number | null> {
  const after = before + kobo;
  const [row] = await db().sql<{ taken: string | number }>`
    WITH w AS (
      SELECT * FROM wallets WHERE account_id = ${accountId}::bigint AND live = ${liveMoney()}::boolean AND frozen <> ''
        AND NOT EXISTS (SELECT 1 FROM wallet_withdrawals x WHERE x.order_id = ${orderId}::int AND x.state IN ('waiting', 'sending', 'help')) FOR UPDATE),
    o AS (
      UPDATE orders SET metadata = metadata || jsonb_build_object('takenBack', ${after}::bigint) FROM w
      WHERE id = ${orderId}::int AND COALESCE((metadata->>'takenBack')::bigint, 0) = ${before}::bigint RETURNING id, reference),
    e AS (
      INSERT INTO wallet_entries (account_id, live, kobo, kind, order_id, key)
      SELECT w.account_id, w.live, -LEAST(w.balance_kobo, ${kobo}::bigint), 'reversed', o.id, 'reversed/' || o.reference || '/' || ${after}::text FROM w, o
      WHERE w.balance_kobo > 0 RETURNING kobo)
    SELECT COALESCE((SELECT -kobo FROM e), 0) AS taken FROM o`;
  return row ? Number(row.taken) : null;
}

/** Stops money from leaving a wallet until a person has looked. */
export async function freeze(accountId: number | string, live: boolean, why: string): Promise<void> {
  await db().sql`INSERT INTO wallets (account_id, live, frozen) VALUES (${accountId}, ${live}, ${why}) ON CONFLICT (account_id, live) DO UPDATE SET frozen = EXCLUDED.frozen`;
}
