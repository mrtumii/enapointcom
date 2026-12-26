import { createHash, createHmac, randomBytes, randomInt } from "node:crypto";
import { db } from "./http.mts";
import { emailReady, receipt, sendEmail } from "./email.mts";
import { isSupplied, shapeSupply, supplyOf } from "./disco.mts";
import { shapeOrder, shapeToken, type OrderRow, type TokenRow } from "./payments.mts";

/*
 * Optional customer accounts: an email address, proved with a 6-digit code. No password.
 *   ACCOUNTS=on   set by the owner. Codes go through Resend, so a real RESEND_API_KEY is needed too.
 * Only fingerprints of codes and sign-in keys are stored.
 */

export const CODE_MINUTES = 10;
const CODE_TRIES = 5;
// Codes sent, at most, in an hour and in a day. The site's own limits don't rely on Netlify's rate limiting, whose
// rules are few on some plans. Receipts with tokens in them leave through the same Resend account, so a flood
// of codes must stop before it can use that up.
const PER_INBOX = { hour: 5, day: 10 };
const PER_SOURCE = 30; // an hour. Many Nigerian phones share one internet address
export const PER_SITE = { hour: 100, day: 500 };
const SESSION_DAYS = 90;
const MAX_PHONES = 10;
const STAFF = "info@enapoint.com";

export type Purpose = "signin" | "delete" | "withdraw";
export const accountsEnabled = () => (process.env.ACCOUNTS || "").trim() === "on" && emailReady();

const fingerprint = (value: string) => createHash("sha256").update(value).digest("hex");
/** A code has only a million values, so its fingerprint needs a secret: the Resend key, which is always there when a code is sent. */
const sealed = (...parts: string[]) => createHmac("sha256", process.env.RESEND_API_KEY || "").update(parts.join("\n")).digest("hex");
/** Text the database can always store: no control characters, and no emoji cut in half. */
const plain = (value: unknown, max: number) => (typeof value === "string" ? [...value.slice(0, max * 4).toWellFormed().replace(/[\u0000-\u001f\u007f]/g, "").trim()].slice(0, max).join("") : "");

/** The same address however it was typed, or "" when it isn't a plain one. */
export function accountEmail(value: unknown): string {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email.length <= 200 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(email) ? email : "";
}
/** Where an address delivers, so ada+1@ and ada+2@ share one limit. */
export function inboxOf(email: string): string {
  const [name, host] = email.split("@"), base = name.split("+")[0] || name;
  return /^g(oogle)?mail\.com$/.test(host) ? `${base.replace(/\./g, "")}@gmail.com` : `${base}@${host}`;
}

/**
 * Emails a code. "wait" when one was just sent or too many were asked for; "failed" when the email didn't go out.
 * For deleting, an address without an account gets no email and the same answer; `later` then sends
 * after we answer, so the time it takes doesn't tell either.
 */
export async function sendCode(email: string, purpose: Purpose, from: string, later?: (work: Promise<unknown>) => void): Promise<"sent" | "wait" | "failed"> {
  const sql = db().sql;
  const code = String(randomInt(1_000_000)).padStart(6, "0"), inbox = inboxOf(email), source = from ? sealed("source", from) : "";
  const [row] = await sql<{ id: number; today: number; now: number }>`
    WITH recent AS (SELECT inbox, purpose, source, created_at > now() - interval '1 hour' AS now FROM account_codes WHERE created_at > now() - interval '1 day'),
    n AS (SELECT count(*)::int AS day, (count(*) FILTER (WHERE now))::int AS hour,
      (count(*) FILTER (WHERE inbox = ${inbox}::text AND purpose = ${purpose}::text))::int AS inbox_day,
      (count(*) FILTER (WHERE inbox = ${inbox}::text AND purpose = ${purpose}::text AND now))::int AS inbox_hour,
      (count(*) FILTER (WHERE source = ${source}::text AND source <> '' AND now))::int AS source_hour FROM recent)
    INSERT INTO account_codes (email, inbox, source, purpose, minute, code_hash, expires_at)
    SELECT ${email}::text, ${inbox}::text, ${source}::text, ${purpose}::text, floor(extract(epoch FROM now()) / 60)::bigint, ${sealed(email, purpose, code)}::text, now() + ${`${CODE_MINUTES} minutes`}::text::interval
    FROM n WHERE day < ${PER_SITE.day}::int AND hour < ${PER_SITE.hour}::int AND inbox_day < ${PER_INBOX.day}::int AND inbox_hour < ${PER_INBOX.hour}::int AND source_hour < ${PER_SOURCE}::int
    ON CONFLICT (inbox, purpose, minute) DO NOTHING
    RETURNING id, (SELECT day FROM n) + 1 AS today, (SELECT hour FROM n) + 1 AS now`;
  if (!row) return "wait";
  // Told once a day: the row that says so can only be made once.
  if ((row.today >= PER_SITE.day || row.now >= PER_SITE.hour) && (await sql`
    INSERT INTO account_codes (email, inbox, purpose, minute, code_hash, expires_at) VALUES (${STAFF}, 'staff', 'alert', floor(extract(epoch FROM now()) / 86400)::bigint, '', now())
    ON CONFLICT (inbox, purpose, minute) DO NOTHING RETURNING id`).length) {
    const m = receipt("No more sign-in codes for now", [["Last hour", String(row.now)], ["Last day", String(row.today)]], ["The site has sent as many codes as it allows, so nobody can sign in until this passes. Buying still works. If this isn't a busy day, somebody may be abusing the form: delete ACCOUNTS in Netlify to stop it."]);
    await sendEmail(STAFF, "ENA Point: sign-in codes have reached their limit", m.html, m.text);
  }
  const send = async () => {
    const what = { delete: "delete your ENA Point account", withdraw: "send your wallet money back to yourself", signin: "sign in to ENA Point" }[purpose];
    const m = receipt(`Your code is ${code}`, [], [
      `Use it to ${what}. It works once, for ${CODE_MINUTES} minutes.`,
      "Nobody from ENA will ever ask you for this code. If you didn't ask for it, ignore this email and nothing happens.",
    ]);
    return sendEmail(email, `${code} is your code to ${what}`, m.html, m.text);
  };
  if (purpose === "delete") {
    const work = sql`SELECT 1 FROM accounts WHERE email = ${email}`.then((found) => (found.length ? send() : false));
    if (later) later(work); else await work;
    return "sent";
  }
  return (await send()) ? "sent" : "failed";
}

/** Whether this is the newest code for this address and purpose. A code works once, and only a few guesses are allowed. */
export async function useCode(email: string, purpose: Purpose, code: unknown): Promise<boolean> {
  const sql = db().sql;
  // The try is counted before the code is looked at, so guesses sent at the same moment are all counted.
  const [row] = await sql<{ id: number; code_hash: string }>`
    UPDATE account_codes SET tries = tries + 1
    WHERE id = (SELECT id FROM account_codes WHERE email = ${email} AND purpose = ${purpose} ORDER BY id DESC LIMIT 1)
      AND tries < ${CODE_TRIES}::int AND used_at IS NULL AND expires_at > now()
    RETURNING id, code_hash`;
  if (!row || row.code_hash !== sealed(email, purpose, plain(code, 20).replace(/\D/g, ""))) return false;
  const [used] = await sql`UPDATE account_codes SET used_at = now() WHERE id = ${row.id} AND used_at IS NULL RETURNING id`;
  return Boolean(used);
}

/** Signs a phone in, making the account the first time. Returns the key the phone keeps. */
export async function openSession(email: string): Promise<string> {
  const sql = db().sql;
  const key = `ena_app_${randomBytes(32).toString("base64url")}`;
  const [account] = await sql<{ id: number }>`
    INSERT INTO accounts (email) VALUES (${email}) ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id`;
  await sql`INSERT INTO account_sessions (account_id, key_hash, expires_at) VALUES (${account.id}, ${fingerprint(key)}, now() + ${`${SESSION_DAYS} days`}::text::interval)`;
  await sql`DELETE FROM account_sessions WHERE account_id = ${account.id} AND (expires_at < now()
    OR id NOT IN (SELECT id FROM account_sessions WHERE account_id = ${account.id} ORDER BY id DESC LIMIT ${MAX_PHONES}::int))`;
  return key;
}

const keyOf = (req: Request) => /^Bearer (ena_app_[\w-]{43})$/.exec(req.headers.get("authorization") || "")?.[1] ?? "";

export type Account = { id: number; email: string; saved: unknown; version: number };
/** The account this phone is signed in to, or null. Using the app keeps it signed in. */
export async function accountOf(req: Request): Promise<Account | null> {
  const key = keyOf(req);
  if (!key) return null;
  const sql = db().sql;
  const [row] = await sql<Account & { session: number; stale: boolean }>`
    SELECT a.id, a.email, a.saved, a.version, s.id AS session, s.expires_at < now() + ${`${SESSION_DAYS - 1} days`}::text::interval AS stale
    FROM account_sessions s JOIN accounts a ON a.id = s.account_id
    WHERE s.key_hash = ${fingerprint(key)} AND s.expires_at > now() AND s.created_at > now() - interval '1 year'`;
  if (!row) return null;
  if (row.stale) await sql`UPDATE account_sessions SET expires_at = now() + ${`${SESSION_DAYS} days`}::text::interval WHERE id = ${row.session}`;
  return row;
}
export async function closeSession(req: Request) {
  await db().sql`DELETE FROM account_sessions WHERE key_hash = ${fingerprint(keyOf(req))}`;
}

/** For a phone that was lost: everything but this one is signed out. */
export async function closeOthers(req: Request, account: Account) {
  await db().sql`DELETE FROM account_sessions WHERE account_id = ${account.id} AND key_hash <> ${fingerprint(keyOf(req))}`;
}
/** Run daily: codes and sign-ins that can't be used any more. */
export async function tidyAccounts() {
  await db().sql`DELETE FROM account_codes WHERE created_at < now() - interval '2 days'`;
  await db().sql`DELETE FROM account_sessions WHERE expires_at < now() OR created_at < now() - interval '1 year'`;
}

/** Deletes the account and signs out every phone. Orders stay, because the law asks for payment records. */
export async function deleteAccount(email: string) {
  await db().sql`DELETE FROM accounts WHERE email = ${email}`;
  await db().sql`DELETE FROM account_codes WHERE email = ${email} AND purpose IN ('signin', 'withdraw')`;
}

/** Keeps only the fields the app uses, at sizes it can produce. */
export function cleanSaved(value: any) {
  const list = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : []);
  const number = (v: unknown) => (/^\d{6,20}$/.test(String(v)) ? String(v) : "");
  return {
    meters: list(value?.meters, 200).map((m) => ({ number: number(m?.number), label: plain(m?.label, 30) })).filter((m) => m.number),
    places: list(value?.places, 20).map((p) => ({ disco: plain(p?.disco, 60), type: p?.type === "postpaid" ? "postpaid" : "prepaid", number: number(p?.number), label: plain(p?.label, 30) })).filter((p) => p.number),
    hidden: list(value?.hidden, 100).map((k) => plain(k, 100)).filter(Boolean),
  };
}
/** Saves over the version the phone last read. False when another phone saved first: it has to read and merge again. */
export async function saveTo(account: Account, version: unknown, saved: ReturnType<typeof cleanSaved>): Promise<boolean> {
  if (!Number.isInteger(version)) return false;
  const [row] = await db().sql`UPDATE accounts SET saved = ${JSON.stringify(saved)}::jsonb, version = version + 1 WHERE id = ${account.id} AND version = ${version as number}::int RETURNING id`;
  return Boolean(row);
}

/** What the app needs to list an order and to buy the same thing again. */
function shapeForApp({ token_row: token, ...o }: OrderRow & { token_row: TokenRow | null }) {
  const answer = { status: o.status, order: shapeOrder(o), token: token ? shapeToken(token) : null };
  if (isSupplied(o)) {
    const s = supplyOf(o), naira = (o.amount_kobo - o.service_charge_kobo) / 100;
    if (s.kind) {
      const plan = s.fields?.variation_code ? String(s.fields.variation_code) : undefined;
      return { ...answer, bill: shapeSupply(o), title: s.name, plan: s.plan, to: s.account, again: { kind: s.kind, service: s.id, account: s.account ?? "", plan, amount: s.kind === "airtime" ? naira : undefined } };
    }
    return { ...answer, disco: shapeSupply(o), title: `${s.name} ${s.type === "postpaid" ? "bill" : "units"}`, again: { kind: "power", disco: s.id, type: s.type, meterNumber: o.meter_number, amount: naira } };
  }
  if (o.purpose === "wallet-topup") return { ...answer, wallet: true, title: "Wallet top-up" };
  if (o.meter_number) return { ...answer, title: "ENA units", again: { kind: "power", type: "prepaid", meterNumber: o.meter_number, amount: o.amount_kobo / 100 } };
  return { ...answer, title: String(o.metadata?.productName || "Shop order") };
}

/** The paid orders that used this address or were paid while signed in, newest first. `mine` is true for the second kind. */
export async function ordersFor({ email, id }: Account) {
  const rows = await db().sql<OrderRow & { token_row: TokenRow | null }>`
    SELECT o.*, (SELECT row_to_json(t) FROM vend_tokens t WHERE t.order_id = o.id LIMIT 1) AS token_row
    FROM orders o WHERE (lower(o.email) = ${email} OR o.metadata->>'buyer' = ${String(id)}::text) AND o.status = 'paid' ORDER BY o.paid_at DESC NULLS LAST, o.id DESC LIMIT 100`;
  return rows.map((o) => ({ ...shapeForApp(o), ...(o.metadata?.buyer === String(id) ? { mine: true } : {}) }));
}
