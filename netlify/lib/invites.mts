import { createHash, randomInt } from "node:crypto";
import { accountOf, accountsEnabled, cleanSaved, inboxOf, type Account } from "./account.mts";
import { billFees } from "./bills.mts";
import { discoFee, supplierReady, supplyOf, type BillKind } from "./disco.mts";
import { db, fail, text } from "./http.mts";
import { walletOf } from "./ledger.mts";
import { logEvent, type OrderRow } from "./payments.mts";
import { isPaystackTestKey, listRefunds, paystackSecret, verifyTransaction } from "./paystack.mts";

/*
 * Refer & Earn: ₦100 off a friend's first purchase, then ₦100 off the inviter's next one (owner, 2026-12-26).
 *   INVITES=on   set by the owner. Needs accounts, because a reward belongs to one.
 * It is a discount on ENA's fee, never money: it can't be cashed out, and what the supplier is paid doesn't change.
 * An order that carries one says so in metadata.saving. The rules are in ena-point-app/invites.md.
 */

export const SAVING_NAIRA = 100;
export const MIN_FRIEND_NAIRA = 1000;
const WAIT_DAYS = 3;
const MONTH_MAX = 20;
/** Payment pages one discount may open in a day. Each can be paid, so without a limit one discount could be used on many. */
const PAGES = 3;

/** Unpaid pages one reward may have open in 30 days. */
const OPEN_MAX = 10;
/** Electricity and TV: the company confirms the meter or decoder, so each new customer is a real one. An internet account can be any number. */
const FRIEND_KINDS: (BillKind | undefined)[] = [undefined, "tv"];

export function invitesEnabled(): boolean {
  if ((process.env.INVITES || "").trim() !== "on" || !accountsEnabled() || !supplierReady()) return false;
  const { tv = 0 } = billFees();
  return Math.max(discoFee() ?? 0, tv) >= SAVING_NAIRA;
}

export type Saving = { why: "friend" | "reward"; kobo: number; account: string; reward?: string };
/** What is being bought. `kind` is empty for electricity, and `number` is the meter, decoder or other account. */
export type Purchase = { kind?: BillKind; number: string; email: string; phone: string; kobo: number; feeKobo: number };

const last10 = (phone: string) => phone.replace(/\D/g, "").slice(-10);
const inbox = (email: string) => (email.includes("@") ? inboxOf(email.toLowerCase()) : "");
const fingerprint = (value: string) => createHash("sha256").update(value).digest("hex");
export const cleanCode = (value: unknown) => text(value, 40).toUpperCase().replace(/[^A-Z0-9]/g, "");

type Person = { number: string; phone: string; inbox: string; card: string };
/**
 * Whether somebody with one of these details paid for power or TV before. With `before`, only orders
 * paid ahead of that one count. Orders whose money went back don't.
 */
async function boughtBefore(p: Person, before: { id: number } | null = null): Promise<boolean> {
  const rows = await db().sql`
    SELECT 1 FROM orders o WHERE o.status = 'paid' AND o.purpose IN ('disco-token', 'bill', 'meter-topup')
      AND COALESCE(o.metadata->'disco'->>'kind', 'power') IN ('power', 'tv')
      AND COALESCE(o.metadata->'disco'->>'state', '') NOT IN ('refund-due', 'refunding', 'refunded')
      AND (o.meter_number = ${p.number}::text OR o.metadata->'disco'->>'account' = ${p.number}::text
        OR (${p.phone}::text <> '' AND right(regexp_replace(o.phone, '\\D', '', 'g'), 10) = ${p.phone}::text)
        OR (${p.inbox}::text <> '' AND inbox_of(o.email) = ${p.inbox}::text)
        OR (${p.card}::text <> '' AND o.metadata->'paystack'->>'card' = ${p.card}::text))
      AND (${before?.id ?? null}::int IS NULL OR (o.paid_at, o.id) < (SELECT x.paid_at, x.id FROM orders x WHERE x.id = ${before?.id ?? null}::int))
    LIMIT 1`;
  return rows.length > 0;
}

/** Whether these are the inviter's own details: their email, a meter saved in the account, or anything on an order of theirs. Airtime and data are often bought for a friend, so only the card counts there. */
async function isInviter(inviter: Pick<Account, "id" | "email" | "saved">, p: Person): Promise<boolean> {
  if (p.inbox && p.inbox === inboxOf(inviter.email)) return true;
  const { meters, places } = cleanSaved(inviter.saved);
  if ([...meters, ...places].some((m) => m.number === p.number)) return true;
  const rows = await db().sql`
    SELECT 1 FROM orders o WHERE o.status = 'paid'
      AND (inbox_of(o.email) = ${inboxOf(inviter.email)}::text OR (o.metadata->'saving'->>'why' = 'reward' AND o.metadata->'saving'->>'account' = ${String(inviter.id)}::text))
      AND ((COALESCE(o.metadata->'disco'->>'kind', '') NOT IN ('airtime', 'data') AND (o.meter_number = ${p.number}::text OR o.metadata->'disco'->>'account' = ${p.number}::text
          OR (${p.phone}::text <> '' AND right(regexp_replace(o.phone, '\\D', '', 'g'), 10) = ${p.phone}::text)))
        OR (${p.card}::text <> '' AND o.metadata->'paystack'->>'card' = ${p.card}::text))
    LIMIT 1`;
  return rows.length > 0;
}

const pagesOf = (keys: string[]) => JSON.stringify([...new Set(keys)].sort().map(fingerprint));
/** Whether these discounts have opened as many payment pages as they may today. */
async function worn(keys: string[]): Promise<boolean> {
  const rows = await db().sql`
    SELECT 1 FROM saving_pages WHERE key IN (SELECT jsonb_array_elements_text(${pagesOf(keys)}::jsonb))
      AND pages >= ${PAGES}::int AND opened_at > now() - interval '1 day' LIMIT 1`;
  return rows.length > 0;
}
/** Counts one more page. False when that is too many, also for requests that arrive together. */
async function countPage(keys: string[]): Promise<boolean> {
  const list = pagesOf(keys);
  const rows = await db().sql`
    INSERT INTO saving_pages (key, pages, opened_at) SELECT k, 1, now() FROM jsonb_array_elements_text(${list}::jsonb) AS k ORDER BY k
    ON CONFLICT (key) DO UPDATE SET opened_at = now(), pages = CASE WHEN saving_pages.opened_at > now() - interval '1 day' THEN saving_pages.pages + 1 ELSE 1 END
      WHERE saving_pages.pages < ${PAGES}::int OR saving_pages.opened_at <= now() - interval '1 day'
    RETURNING key`;
  return rows.length === JSON.parse(list).length;
}

/** A page that never opened doesn't count. */
const uncountPage = (keys: string[]) => db().sql`UPDATE saving_pages SET pages = pages - 1 WHERE pages > 0 AND key IN (SELECT jsonb_array_elements_text(${pagesOf(keys)}::jsonb))`;

const NOT_NEW = "This code is for a first purchase of electricity or TV, by someone who hasn't bought here before. Your price is unchanged.";
const WORN = "This discount has opened several payment pages today. Pay on one of those, or use it again tomorrow.";
type Found = { saving: Saving; keys: string[] } | { problem: string };

async function forFriend(code: string, me: Account | null, buy: Purchase): Promise<Found> {
  if (!FRIEND_KINDS.includes(buy.kind) || buy.feeKobo < SAVING_NAIRA * 100 || buy.kobo < MIN_FRIEND_NAIRA * 100) {
    return { problem: `This code works on electricity and TV of ₦${MIN_FRIEND_NAIRA.toLocaleString("en-NG")} or more that has a service charge.` };
  }
  const [inviter] = await db().sql<Account>`SELECT id, email, saved, version FROM accounts WHERE invite_code = ${code}`;
  if (!inviter) return { problem: "We don't know that code. Check it with the person who sent it." };
  const person = { number: buy.number, phone: last10(buy.phone), inbox: inbox(buy.email), card: "" };
  if (String(me?.id) === String(inviter.id) || (await isInviter(inviter, person)) || (await boughtBefore(person))) return { problem: NOT_NEW };
  const keys = [`number ${person.number}`, `phone ${person.phone}`, `inbox ${person.inbox}`];
  return (await worn(keys)) ? { problem: WORN } : { saving: { why: "friend", kobo: SAVING_NAIRA * 100, account: String(inviter.id) }, keys };
}

/** Rewards an account can use now. One is used when an order that carries it was paid, and free again when that money goes back. */
const freeRewards = (account: Account) => db().sql<{ id: string | number }>`
  SELECT r.id FROM rewards r WHERE r.account_id = ${account.id} AND r.state = 'ready' AND NOT EXISTS (
    SELECT 1 FROM orders o WHERE o.metadata->'saving'->>'reward' = r.id::text AND o.status = 'paid'
      AND COALESCE(o.metadata->'disco'->>'state', '') NOT IN ('refund-due', 'refunding', 'refunded'))
    AND (SELECT count(*) FROM orders o WHERE o.metadata->'saving'->>'reward' = r.id::text AND o.status = 'pending' AND o.created_at > now() - interval '30 days') < ${OPEN_MAX}::int
  ORDER BY r.id LIMIT 50`;

async function forInviter(me: Account, buy: Purchase): Promise<Found | null> {
  if (buy.feeKobo < SAVING_NAIRA * 100) return null; // kept for a purchase it can take the whole ₦100 off
  for (const { id } of await freeRewards(me)) {
    const keys = [`reward ${id}`];
    if (!(await worn(keys))) return { saving: { why: "reward", kobo: SAVING_NAIRA * 100, account: String(me.id), reward: String(id) }, keys };
  }
  return null;
}

async function find(req: Request, invite: unknown, buy: Purchase): Promise<{ found: Exclude<Found, { problem: string }> | null; problem: string }> {
  if (!invitesEnabled()) return { found: null, problem: "" };
  const code = cleanCode(invite), me = await accountOf(req);
  const friend = code ? await forFriend(code, me, buy) : null;
  if (friend && "saving" in friend) return { found: friend, problem: "" };
  const own = me && (await forInviter(me, buy));
  return { found: own && "saving" in own ? own : null, problem: friend?.problem ?? "" };
}

/** For the review step: the discount this purchase would get, and why a code doesn't work. A problem never stops the purchase. */
export async function quoteSaving(req: Request, invite: unknown, buy: Purchase) {
  const { found, problem } = await find(req, invite, buy);
  return { ...(found ? { savingKobo: found.saving.kobo, savingWhy: found.saving.why } : {}), ...(problem ? { inviteProblem: problem } : {}) };
}

/**
 * For the payment step: opens the page with the discount the review step showed (`savingKobo` in the request), checked
 * again and counted. A purchase that showed none gets none, so what is paid is always what was shown.
 */
export async function withSaving(req: Request, body: Record<string, unknown> | null, buy: Purchase, open: (saving: Saving | null) => Promise<Response>): Promise<Response> {
  if (!Number(body?.savingKobo)) return open(null);
  const { found } = await find(req, body?.invite, buy);
  if (!found || found.saving.kobo !== Number(body?.savingKobo) || !(await countPage(found.keys))) {
    return fail("The discount has changed since you looked. We haven't taken a payment. Go back and check the price again.", 409);
  }
  const page = await open(found.saving);
  if (!page.ok) await uncountPage(found.keys);
  return page;
}

const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // none that look alike
/** The account's code, made the first time, and how its rewards stand. Nothing here says who the friends are. */
export async function invitesOf(account: Account) {
  const sql = db().sql;
  let code = "";
  for (let i = 0; i < 5 && !code; i++) {
    const fresh = Array.from({ length: 7 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
    const [row] = await sql<{ invite_code: string | null }>`
      UPDATE accounts SET invite_code = COALESCE(invite_code, ${fresh}::text) WHERE id = ${account.id}
        AND NOT EXISTS (SELECT 1 FROM accounts WHERE invite_code = ${fresh}::text) RETURNING invite_code`;
    code = row?.invite_code ?? "";
  }
  const [{ waiting }] = await sql<{ waiting: number }>`SELECT count(*)::int AS waiting FROM rewards WHERE account_id = ${account.id} AND state = 'waiting'`;
  return { code, waiting, ready: (await freeRewards(account)).length };
}

type Waiting = { id: string | number; account_id: string | number; account: Account; order: OrderRow };
/** Every hour: notes friends' delivered purchases, and decides on those that are three days old. */
export async function checkInvites(): Promise<number> {
  const sql = db().sql;
  await sql`DELETE FROM saving_pages WHERE opened_at < now() - interval '2 days'`;
  if (!paystackSecret()) return 0;
  // Test money never earns a reward that real money could use.
  await sql`
    INSERT INTO rewards (account_id, order_id)
    SELECT a.id, o.id FROM orders o JOIN accounts a ON a.id::text = o.metadata->'saving'->>'account'
    WHERE o.metadata->'saving'->>'why' = 'friend' AND o.status = 'paid' AND o.metadata->'disco'->>'state' = 'delivered'
      AND (o.metadata->>'live')::boolean = ${!isPaystackTestKey()}::boolean AND NOT EXISTS (SELECT 1 FROM rewards r WHERE r.order_id = o.id)
    ON CONFLICT DO NOTHING`;
  const due = await sql<Waiting>`
    SELECT r.id, r.account_id, row_to_json(a) AS account, row_to_json(o) AS "order" FROM rewards r
    JOIN accounts a ON a.id = r.account_id JOIN orders o ON o.id = r.order_id
    WHERE r.state = 'waiting' AND (o.metadata->'disco'->>'checkedAt')::timestamptz < now() - ${`${WAIT_DAYS} days`}::text::interval
      AND (o.metadata->>'live')::boolean = ${!isPaystackTestKey()}::boolean
    ORDER BY random() LIMIT 20`;
  for (const w of due) await decide(w).catch((e) => console.error("[invites]", e instanceof Error ? e.message : e));
  return due.length;
}

async function decide({ id, account, order }: Waiting): Promise<void> {
  const why = await refusal(account, order);
  if (why === "later") return;
  const sql = db().sql;
  const [row] = why
    ? await sql`UPDATE rewards SET state = 'void' WHERE id = ${id} AND state = 'waiting' RETURNING id`
    : await sql`UPDATE rewards SET state = 'ready', ready_at = now() WHERE id = ${id} AND state = 'waiting'
        AND (SELECT count(*) FROM rewards r WHERE r.account_id = ${account.id} AND r.ready_at > now() - interval '30 days') < ${MONTH_MAX}::int RETURNING id`;
  if (row) return logEvent(order, "invites", why ? `no-reward:${why}` : "reward-ready", {});
  if (!why && (await sql`UPDATE rewards SET state = 'void' WHERE id = ${id} AND state = 'waiting' RETURNING id`).length) await logEvent(order, "invites", "no-reward:month-limit", {});
}

/** Why a friend's purchase earns nothing, "" when it does, or "later" when Paystack can't be asked just now. */
async function refusal(account: Account, order: OrderRow): Promise<string> {
  const person: Person = {
    number: order.meter_number || supplyOf(order).account || "", phone: last10(order.phone), inbox: inbox(order.email),
    card: String((order.metadata?.paystack as { card?: string } | undefined)?.card ?? ""),
  };
  if (order.status !== "paid" || supplyOf(order).state !== "delivered") return "not-delivered";
  if (await isInviter(account, person)) return "same-person";
  if (await boughtBefore(person, order)) return "not-first";
  if (order.provider === "wallet") return (await walletOf(String(order.metadata?.buyer))).frozen ? "reversed" : ""; // its money was confirmed when it was added
  const [tx, refunds] = await Promise.all([verifyTransaction(order.reference), order.provider_ref ? listRefunds(order.provider_ref) : null]);
  if (!tx || !refunds) return "later";
  return tx.status === "success" && !refunds.some((r) => r.status !== "failed") ? "" : "reversed";
}

/** The friend's payment was disputed or sent back: a reward for it that wasn't used yet goes away. */
export async function paymentReversed(order: OrderRow): Promise<void> {
  const [row] = await db().sql`
    INSERT INTO rewards (account_id, order_id, state)
    SELECT a.id, o.id, 'void' FROM orders o JOIN accounts a ON a.id::text = o.metadata->'saving'->>'account' WHERE o.id = ${order.id} AND o.metadata->'saving'->>'why' = 'friend'
    ON CONFLICT (order_id) DO UPDATE SET state = 'void' WHERE rewards.state <> 'void' RETURNING id`;
  if (row) await logEvent(order, "invites", "no-reward:reversed", {});
}

/** The same for what was bought from a wallet, when a payment into that wallet was taken back. */
export async function walletReversed(buyer: string): Promise<void> {
  await db().sql`
    INSERT INTO rewards (account_id, order_id, state)
    SELECT a.id, o.id, 'void' FROM orders o JOIN accounts a ON a.id::text = o.metadata->'saving'->>'account'
    WHERE o.provider = 'wallet' AND o.metadata->>'buyer' = ${buyer}::text AND o.metadata->'saving'->>'why' = 'friend'
    ON CONFLICT (order_id) DO UPDATE SET state = 'void' WHERE rewards.state IN ('waiting', 'ready')`;
}
