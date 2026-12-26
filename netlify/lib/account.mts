import { createHash, randomBytes, randomInt } from "node:crypto";
import { db, isEmail, text } from "./http.mts";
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
const CODES_PER_HOUR = 5;
const CODES_PER_DAY = 10;
const SESSION_DAYS = 90;
const MAX_PHONES = 10;

export type Purpose = "signin" | "delete";
export const accountsEnabled = () => (process.env.ACCOUNTS || "").trim() === "on" && emailReady();

const fingerprint = (...parts: string[]) => createHash("sha256").update(parts.join("\n")).digest("hex");
/** The same address however it was typed, or "" when it isn't one. */
export function accountEmail(value: unknown): string {
  const email = text(value, 200).toLowerCase();
  return isEmail(email) ? email : "";
}

/** Emails a code. "wait" when one was just sent or too many were asked for; "failed" when the email didn't go out. */
export async function sendCode(email: string, purpose: Purpose): Promise<"sent" | "wait" | "failed"> {
  const sql = db().sql;
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  await sql`DELETE FROM account_codes WHERE created_at < now() - interval '2 days'`;
  const [row] = await sql<{ id: number }>`
    INSERT INTO account_codes (email, purpose, minute, code_hash, expires_at)
    SELECT ${email}::text, ${purpose}::text, floor(extract(epoch FROM now()) / 60)::bigint, ${fingerprint(email, purpose, code)}::text, now() + ${`${CODE_MINUTES} minutes`}::text::interval
    WHERE (SELECT count(*) FROM account_codes WHERE email = ${email}::text AND created_at > now() - interval '1 hour') < ${CODES_PER_HOUR}::int
      AND (SELECT count(*) FROM account_codes WHERE email = ${email}::text AND created_at > now() - interval '1 day') < ${CODES_PER_DAY}::int
    ON CONFLICT (email, purpose, minute) DO NOTHING
    RETURNING id`;
  if (!row) return "wait";
  const what = purpose === "delete" ? "delete your ENA Point account" : "sign in to ENA Point";
  const m = receipt(`Your code is ${code}`, [], [
    `Use it to ${what}. It works once, for ${CODE_MINUTES} minutes.`,
    "Nobody from ENA will ever ask you for this code. If you didn't ask for it, ignore this email and nothing happens.",
  ]);
  if (await sendEmail(email, `${code} is your code to ${what}`, m.html, m.text)) return "sent";
  await sql`DELETE FROM account_codes WHERE id = ${row.id}`; // so they can try again straight away
  return "failed";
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
  if (!row || row.code_hash !== fingerprint(email, purpose, text(code, 20).replace(/\D/g, ""))) return false;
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

export type Account = { id: number; email: string; saved: unknown };
/** The account this phone is signed in to, or null. Using the app keeps it signed in. */
export async function accountOf(req: Request): Promise<Account | null> {
  const key = keyOf(req);
  if (!key) return null;
  const sql = db().sql;
  const [row] = await sql<Account & { session: number; stale: boolean }>`
    SELECT a.id, a.email, a.saved, s.id AS session, s.expires_at < now() + ${`${SESSION_DAYS - 1} days`}::text::interval AS stale
    FROM account_sessions s JOIN accounts a ON a.id = s.account_id
    WHERE s.key_hash = ${fingerprint(key)} AND s.expires_at > now()`;
  if (!row) return null;
  if (row.stale) await sql`UPDATE account_sessions SET expires_at = now() + ${`${SESSION_DAYS} days`}::text::interval WHERE id = ${row.session}`;
  return row;
}
export async function closeSession(req: Request) {
  await db().sql`DELETE FROM account_sessions WHERE key_hash = ${fingerprint(keyOf(req))}`;
}

/** Deletes the account and signs out every phone. Orders stay, because the law asks for payment records. */
export async function deleteAccount(email: string) {
  await db().sql`DELETE FROM accounts WHERE email = ${email}`;
  await db().sql`DELETE FROM account_codes WHERE email = ${email} AND purpose = 'signin'`;
}

/** Keeps only the fields the app uses, at sizes it can produce. */
export function cleanSaved(value: any) {
  const list = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : []);
  const number = (v: unknown) => (/^\d{6,20}$/.test(String(v)) ? String(v) : "");
  return {
    meters: list(value?.meters, 50).map((m) => ({ number: number(m?.number), label: text(m?.label, 30) })).filter((m) => m.number),
    places: list(value?.places, 20).map((p) => ({ disco: text(p?.disco, 60), type: p?.type === "postpaid" ? "postpaid" : "prepaid", number: number(p?.number), label: text(p?.label, 30) })).filter((p) => p.number),
    hidden: list(value?.hidden, 100).map((k) => text(k, 100)).filter(Boolean),
  };
}
export async function saveTo(account: Account, saved: ReturnType<typeof cleanSaved>) {
  await db().sql`UPDATE accounts SET saved = ${JSON.stringify(saved)}::jsonb WHERE id = ${account.id}`;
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
  if (o.meter_number) return { ...answer, title: "ENA units", again: { kind: "power", type: "prepaid", meterNumber: o.meter_number, amount: o.amount_kobo / 100 } };
  return { ...answer, title: String(o.metadata?.productName || "Shop order") };
}

/** The paid orders that used this address, newest first. */
export async function ordersFor(email: string) {
  const rows = await db().sql<OrderRow & { token_row: TokenRow | null }>`
    SELECT o.*, (SELECT row_to_json(t) FROM vend_tokens t WHERE t.order_id = o.id LIMIT 1) AS token_row
    FROM orders o WHERE lower(o.email) = ${email} AND o.status = 'paid' ORDER BY o.paid_at DESC NULLS LAST, o.id DESC LIMIT 100`;
  return rows.map(shapeForApp);
}
