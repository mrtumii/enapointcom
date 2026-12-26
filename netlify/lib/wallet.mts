import { accountsEnabled, type Account } from "./account.mts";
import { supplierReady, supplyOf } from "./disco.mts";
import { receipt, sendEmail } from "./email.mts";
import { db, fail, json, reference } from "./http.mts";
import { askWithdrawal, awaitsRefund, freeze, liveMoney, removeReversed, returnWithdrawal, sourcesOf, walletOf } from "./ledger.mts";
import { walletReversed } from "./invites.mts";
import { logEvent, type OrderRow } from "./payments.mts";
import { createRefund, initialize, listRefunds, paystackSecret, type Refund } from "./paystack.mts";

/*
 * The wallet: money a customer adds through Paystack, spends in the app, or takes back.
 *   WALLET=on          set by the owner
 *   WALLET_APPROVED    where the written yes of a Nigerian lawyer and of Paystack can be found, such as a letter's date.
 * Holding customers' money may need a Central Bank licence, so both are needed before anyone can add or spend money.
 * Reading a balance and taking money out keep working while it is off. The rules are in ena-point-app/wallet.md.
 */

export const MIN_TOPUP_NAIRA = 1000;
export const MAX_TOPUP_NAIRA = 20000;
export const MAX_HELD_NAIRA = 50000;
const STAFF = "info@enapoint.com";

export const walletEnabled = () =>
  (process.env.WALLET || "").trim() === "on" && (process.env.WALLET_APPROVED || "").trim().length >= 6 && accountsEnabled() && supplierReady();

const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG")}`;
const tell = (to: string, subject: string, rows: [string, string][], notes: string[]) => { const m = receipt(subject, rows, notes); return sendEmail(to, subject, m.html, m.text); };

/** What the app's wallet page shows. */
export async function walletPage(account: Account) {
  const sql = db().sql, live = liveMoney();
  const { kobo, frozen } = await walletOf(account.id);
  const entries = await sql<{ kobo: string | number; kind: string; created_at: string; reference: string; name: string | null }>`
    SELECT e.kobo, e.kind, e.created_at, o.reference, o.metadata->'disco'->>'name' AS name FROM wallet_entries e JOIN orders o ON o.id = e.order_id
    WHERE e.account_id = ${account.id} AND e.live = ${live} ORDER BY e.id DESC LIMIT 50`;
  const [{ leaving }] = await sql<{ leaving: string | number }>`
    SELECT COALESCE(sum(kobo), 0) AS leaving FROM wallet_withdrawals WHERE account_id = ${account.id} AND live = ${live} AND state IN ('waiting', 'sending', 'help')`;
  return { balanceKobo: kobo, frozen, leavingKobo: Number(leaving), entries: entries.map((e) => ({ kobo: Number(e.kobo), kind: e.kind, at: e.created_at, reference: e.reference, name: e.name })) };
}

/** Opens a Paystack page that fills the wallet. The balance changes only once Paystack has confirmed the payment. */
export async function openTopup(req: Request, account: Account, amount: unknown): Promise<Response> {
  if (!walletEnabled()) return fail("Adding money isn't switched on right now.", 503);
  const n = Number(amount);
  if (!Number.isInteger(n) || n < MIN_TOPUP_NAIRA || n > MAX_TOPUP_NAIRA) return fail(`Add between ${naira(MIN_TOPUP_NAIRA * 100)} and ${naira(MAX_TOPUP_NAIRA * 100)} at a time.`);
  const sql = db().sql;
  if ((await walletOf(account.id)).frozen) return fail("Your wallet is being checked. Please write to us from Help.", 409);
  const ref = reference("WAL", 10);
  const [order] = await sql<OrderRow>`
    INSERT INTO orders (reference, email, purpose, amount_kobo, provider, metadata)
    VALUES (${ref}, ${account.email}, 'wallet-topup', ${n * 100}, 'paystack', ${JSON.stringify({ buyer: String(account.id), live: liveMoney(), productName: "Wallet top-up" })}::jsonb) RETURNING *`;
  // Counted after this one is saved, so pages asked for at the same moment see each other.
  // Pages opened in the last hour may still be paid. What was added today counts too, so a stolen card can't be run through the wallet.
  const [{ kobo, open, today }] = await sql<{ kobo: number; open: number; today: number }>`
    SELECT COALESCE((SELECT balance_kobo FROM wallets WHERE account_id = ${account.id} AND live = ${liveMoney()}), 0)::float AS kobo,
      COALESCE(sum(amount_kobo) FILTER (WHERE status = 'pending' AND created_at > now() - interval '1 hour'), 0)::float AS open,
      COALESCE(sum(amount_kobo) FILTER (WHERE status = 'paid' AND paid_at > now() - interval '1 day'), 0)::float AS today
    FROM orders WHERE purpose = 'wallet-topup' AND metadata->>'buyer' = ${String(account.id)}::text AND created_at > now() - interval '4 days'`;
  if (Math.max(kobo, today) + open > MAX_HELD_NAIRA * 100) {
    await sql`UPDATE orders SET status = 'failed' WHERE id = ${order.id}`;
    return fail(`A wallet can hold ${naira(MAX_HELD_NAIRA * 100)}, and take that much in one day. ${open > n * 100 ? "A payment page you opened in the last hour counts too. " : ""}Try a smaller amount.`, 409);
  }
  const page = await initialize({
    email: account.email, amountKobo: order.amount_kobo, reference: ref, metadata: { purpose: "wallet-topup" },
    callbackUrl: `${new URL(req.url).origin}/pay/return.html?reference=${encodeURIComponent(ref)}`,
  });
  if (!page.url) {
    await sql`UPDATE orders SET status = 'failed' WHERE id = ${order.id}`;
    await logEvent(order, "paystack", "initialize-failed", { httpStatus: page.status, message: page.message });
    return fail("We couldn't reach the payment provider just now. Please try again in a moment.", 502);
  }
  await sql`UPDATE orders SET authorization_url = ${page.url} WHERE id = ${order.id}`;
  return json({ reference: ref, authorizationUrl: page.url }, 201);
}

/** After a top-up was credited: the receipt, and a warning when its account is gone. */
export async function topupPaid(order: OrderRow): Promise<void> {
  const rows: [string, string][] = [["Added", naira(order.amount_kobo)], ["Reference", order.reference]];
  if (!(await db().sql`SELECT 1 FROM accounts WHERE id::text = ${String(order.metadata?.buyer)}::text`).length) {
    await tell(STAFF, `Top-up for a deleted account ${order.reference}`, [...rows, ["Email", order.email]], ["This was paid after its account was deleted, so the customer can't reach the money. Send it back in Paystack."]);
    return;
  }
  await tell(order.email, "Money added to your wallet", rows, ["You can spend it in the ENA Point app, or send it back to yourself from the Wallet page at any time."]);
}

/** The customer wants an undelivered order's money in the wallet instead of back on the card. A person still approves it. */
export async function chooseWalletRefund(account: Account, ref: string): Promise<boolean> {
  if (!walletEnabled()) return false;
  const rows = await db().sql`
    UPDATE orders SET metadata = metadata || '{"refundTo":"wallet"}'::jsonb
    WHERE reference = ${ref} AND metadata->>'buyer' = ${String(account.id)}::text AND status = 'paid' AND metadata->'disco'->>'state' = 'refund-due' AND metadata->>'disputed' IS NULL AND (metadata->>'live')::boolean = ${liveMoney()}
    RETURNING id`;
  return rows.length > 0;
}

/** Sends the whole balance back to the payments it came from, once the owner approves. */
export async function withdrawAll(account: Account, shownKobo: number): Promise<"asked" | "changed" | "empty" | "frozen"> {
  const { kobo, frozen } = await walletOf(account.id);
  if (frozen) return "frozen";
  if (!kobo) return "empty";
  if (kobo !== shownKobo) return "changed";
  let left = kobo;
  const parts = [];
  for (const s of await sourcesOf(account.id)) {
    const part = Math.min(left, s.kobo);
    if (part > 0) parts.push({ order: s.order, kobo: part });
    left -= part;
  }
  if (left > 0) throw new Error(`wallet ${account.id} holds ${left} kobo more than was ever paid in`);
  if (!(await askWithdrawal(account.id, parts))) return "changed";
  await tell(STAFF, "Approve a wallet withdrawal", [["Amount", naira(kobo)], ["Customer", account.email]], ["Nothing is sent until you approve it: open the staff console, Tokens and bills, Wallet withdrawals."]);
  await tell(account.email, "We have your withdrawal request", [["Amount", naira(kobo)]], ["Our team approves it first. It then goes back to the card or account you added it from, which can take up to 10 working days.", "If you didn't ask for this, write to info@enapoint.com now."]);
  return "asked";
}

/** Why this account can't be deleted yet, or "". */
export async function walletHolds(email: string): Promise<string> {
  const [row] = await db().sql<{ money: boolean; moving: boolean }>`
    SELECT EXISTS (SELECT 1 FROM wallets w WHERE w.account_id = a.id AND w.balance_kobo > 0) AS money,
      EXISTS (SELECT 1 FROM wallet_withdrawals w WHERE w.account_id = a.id AND w.state IN ('waiting', 'sending', 'help'))
      OR EXISTS (SELECT 1 FROM orders o WHERE o.metadata->>'buyer' = a.id::text AND (
        (o.purpose = 'wallet-topup' AND o.status = 'pending' AND o.created_at > now() - interval '1 day')
        OR ((o.provider = 'wallet' OR o.metadata->>'refundTo' = 'wallet') AND o.status = 'paid' AND COALESCE(o.metadata->'disco'->>'state', '') NOT IN ('delivered', 'refunded')))) AS moving
    FROM accounts a WHERE a.email = ${email}`;
  if (row?.money) return "Your wallet still has money in it. Send it back to yourself or spend it first, then delete the account.";
  return row?.moving ? "Some of your money is still on its way. You can delete the account once it has arrived." : "";
}

/* ---------------------------------------------------------------- withdrawals: approved by a person, sent once */
type Withdrawal = { changed_at: string; id: string | number; account_id: string | number; order_id: number; kobo: string | number; state: string; disputed: boolean; reference: string; provider_ref: string | null; email: string; live: boolean };
/** Paystack gives this note back with the refund. It is how one withdrawal is recognised among several of the same payment. */
const noteOf = (w: { id: string | number }) => `Wallet withdrawal ${w.id}.`;
const mine = (refunds: Refund[], w: Withdrawal) => refunds.find((r) => r.merchant_note === noteOf(w));

const load = (id: string) => db().sql<Withdrawal>`
  SELECT w.*, o.reference, o.provider_ref, o.email, o.metadata->>'disputed' IS NOT NULL AS disputed FROM wallet_withdrawals w JOIN orders o ON o.id = w.order_id WHERE w.id::text = ${id}::text AND w.live = ${liveMoney()}`;
async function moveTo(w: Withdrawal, from: string[], state: string, detail = ""): Promise<boolean> {
  const rows = await db().sql`
    UPDATE wallet_withdrawals SET state = ${state}, detail = ${detail}, changed_at = now()
    WHERE id = ${w.id} AND state IN (SELECT jsonb_array_elements_text(${JSON.stringify(from)}::jsonb)) RETURNING id`;
  if (rows.length) await logEvent({ id: w.order_id, reference: w.reference }, "wallet", `withdrawal-${state}`, { withdrawal: String(w.id), detail });
  return rows.length > 0;
}

/** Follows what Paystack says about a withdrawal it has. */
async function follow(w: Withdrawal, refund: Refund): Promise<void> {
  const status = String(refund.status || "pending");
  if (status === "processed") {
    if (await moveTo(w, ["sending", "help"], "sent")) {
      await tell(w.email, "Your money is on its way back", [["Amount", naira(Number(w.kobo))], ["Reference", w.reference]], ["Paystack has sent it to the card or account you paid from. Your bank can take up to 10 working days to show it."]);
    }
  } else if (status === "failed" || status === "needs-attention") {
    if (await moveTo(w, ["sending"], "help", `Paystack: ${status}`)) {
      await tell(STAFF, "A wallet withdrawal needs a person", [["Amount", naira(Number(w.kobo))], ["Payment", w.reference]], [status === "failed" ? "Paystack couldn't send it. Open the payment in Paystack. If the money didn't go, put it back in the wallet on the staff page." : "Paystack needs the customer's bank details. Finish it in Paystack; this page follows by itself."]);
    }
  } else if (w.state === "help") await moveTo(w, ["help"], "sending");
}

/** Staff's "Approve". This is the only way money leaves a wallet for a card or bank account. */
export async function approveWithdrawal(id: string): Promise<"sending" | "refused" | "unknown" | "gone" | "disputed"> {
  const [w] = await load(id);
  if (!w || !paystackSecret() || !w.provider_ref) return "gone";
  if (w.disputed) return "disputed"; // the bank may already be taking it back
  const [wallet] = await db().sql`SELECT 1 FROM wallets WHERE account_id = ${w.account_id} AND live = ${w.live} AND frozen <> ''`;
  if (wallet) return "refused";
  if (!(await moveTo(w, ["waiting"], "sending"))) return "gone";
  const r = await createRefund({ transactionId: w.provider_ref, reference: `${w.reference}-W${w.id}`, amountKobo: Number(w.kobo), note: noteOf(w) });
  if (r.ok) { await follow({ ...w, state: "sending" }, r.data ?? {}); return "sending"; }
  if (r.status >= 400 && r.status < 500 && ![408, 409, 429].includes(r.status)) {
    await moveTo(w, ["sending"], "waiting", `Paystack refused: ${r.message}`.slice(0, 200));
    return "refused";
  }
  // No clear answer. It may have been sent, so it is looked for and never sent again.
  await moveTo(w, ["sending"], "help", "Paystack didn't answer");
  return "unknown";
}

/** Staff's "Put it back" and "It was sent", for one that Paystack never got or can't finish. */
export async function settleWithdrawal(id: string, sent: boolean): Promise<boolean> {
  const [w] = await load(id);
  if (!w) return false;
  if (sent) return moveTo(w, ["help"], "sent", "Marked by staff");
  // Asked once more: money that went must not be put back as well.
  if (w.state === "help") {
    const refunds = w.provider_ref ? await listRefunds(w.provider_ref) : null;
    const found = refunds && mine(refunds, w);
    if (!refunds || (found && found.status !== "failed")) return false;
    // Paystack's list can be behind. One it doesn't show yet gets an hour.
    if (!found && Date.now() - new Date(w.changed_at).getTime() < 3600_000) return false;
  }
  if (!(await returnWithdrawal(id))) return false;
  await logEvent({ id: w.order_id, reference: w.reference }, "wallet", "withdrawal-returned", { withdrawal: String(w.id) });
  await tell(w.email, "Your money is back in your wallet", [["Amount", naira(Number(w.kobo))]], ["We couldn't send it to the way you paid. Write to us from Help in the app, and we'll sort it out with you."]);
  return true;
}

/** Whether this Paystack payment ended up in a wallet: a top-up, or a refund the customer took there. */
export const filledWallet = (o: OrderRow) => o.purpose === "wallet-topup" || (o.provider === "paystack" && o.metadata?.refundTo === "wallet" && supplyOf(o)?.state === "refunded");

const withdrawalsOf = (orderId: number) => db().sql<Withdrawal>`
  SELECT w.*, o.reference, o.provider_ref, o.email FROM wallet_withdrawals w JOIN orders o ON o.id = w.order_id WHERE w.order_id = ${orderId} AND w.state <> 'returned'`; // one that was put back must not be paid out as well
const takenBack = (o: OrderRow) => Number(o.metadata?.takenBack ?? 0);
/** What Paystack sent back of a payment outside our withdrawals. One that staff finished by hand and marked as sent is ours too. */
function sentOutside(refunds: Refund[], ours: Withdrawal[], finished = false): number {
  const live = refunds.filter((r) => r.status !== "failed"), total = (list: { amount?: unknown; kobo?: unknown }[]) => list.reduce((sum, x) => sum + Number(x.amount ?? x.kobo), 0);
  const byHand = ours.filter((w) => w.state === "sent" && !mine(live, w));
  return Math.max(0, total(live.filter((r) => (!finished || r.status === "processed") && !ours.some((w) => r.merchant_note === noteOf(w)))) - total(byHand));
}

/** Paystack reports a dispute or a refund on a payment that filled a wallet. One we didn't make means the money may be gone, so the wallet stops until a person has looked. False when Paystack couldn't be asked. */
export async function topupReversed(order: OrderRow, dispute: boolean): Promise<boolean> {
  const account = String(order.metadata?.buyer);
  if (dispute) {
    const open = (await withdrawalsOf(order.id)).some((w) => w.state !== "sent");
    if (order.metadata?.disputed && !open && !(await sourcesOf(account)).some((s) => s.order === order.id)) return true; // already taken out
    await db().sql`UPDATE orders SET metadata = metadata || '{"disputed":true}'::jsonb WHERE id = ${order.id}`;
  } else {
    const refunds = order.provider_ref ? await listRefunds(order.provider_ref) : [];
    if (!refunds) return false;
    const ours = await withdrawalsOf(order.id);
    for (const w of ours) { const r = mine(refunds, w); if (r) await follow(w, r); }
    if (sentOutside(refunds, ours) <= takenBack(order)) return true;
  }
  const why = dispute ? "A payment into it is disputed" : "A payment into it was refunded in Paystack";
  await freeze(account, Boolean(order.metadata?.live), `${why}: ${order.reference}`);
  await walletReversed(account);
  await logEvent(order, "wallet", "frozen", { why });
  await tell(STAFF, `Wallet frozen ${order.reference}`, [["Why", why], ["Amount", naira(order.amount_kobo)], ["Customer", order.email]], ["No money can leave this wallet until you unfreeze it on the staff page. If the money really went back to the customer's bank, take that payment out of the wallet there first."]);
  return true;
}

type Removable = { order: OrderRow; kobo: number; back: number; pending: boolean; disputed: boolean };
/**
 * How much of each payment staff may take out of a frozen wallet: all that is left of a disputed one, or what Paystack has finished refunding.
 * A refund still on its way is listed as pending. null when Paystack didn't answer.
 */
async function removable(account: string | number): Promise<Removable[] | null> {
  const found: Removable[] = [];
  for (const s of await sourcesOf(account)) {
    const [order] = await db().sql<OrderRow>`SELECT * FROM orders WHERE id = ${s.order}`;
    let kobo = s.kobo, pending = false;
    const disputed = Boolean(order.metadata?.disputed);
    if (!disputed) {
      const refunds = await listRefunds(order.provider_ref!);
      if (!refunds) return null;
      const ours = await withdrawalsOf(order.id), left = (finished: boolean) => Math.min(s.kobo, sentOutside(refunds, ours, finished) - s.back);
      pending = left(true) <= 0;
      kobo = left(!pending);
    }
    if (kobo > 0) found.push({ order, kobo, back: s.back, pending, disputed });
  }
  return found;
}
/** Staff's "Take out" on a frozen wallet. Answers with what to tell them. */
export async function takeOut(account: string, ref: string): Promise<{ ok: boolean; reply: string }> {
  const all = await removable(account);
  if (!all) return { ok: false, reply: "Paystack didn't answer, so nothing changed. Try again in a few minutes." };
  const part = all.find((p) => p.order.reference === ref);
  if (!part) return { ok: false, reply: "Nothing changed. Nothing of this payment has to leave the wallet." };
  if (part.pending) return { ok: false, reply: "Nothing changed. Paystack is still sending this refund. Wait until it has finished, and keep the wallet frozen." };
  if (await awaitsRefund(account)) return { ok: false, reply: "Nothing changed. This customer paid for something from the wallet that isn't delivered yet. Finish or refund that order first, so its money can be taken out too." };
  const taken = await removeReversed(account, part.order.id, part.kobo, part.back);
  if (taken === null) return { ok: false, reply: "Nothing changed. If a withdrawal of this payment is open, finish that or put it back first." };
  await logEvent(part.order, "wallet", "taken-out", { wentBackKobo: part.kobo, takenKobo: taken });
  return { ok: true, reply: `${naira(taken)} was taken out of the wallet.${taken < part.kobo ? ` The other ${naira(part.kobo - taken)} was already spent.` : ""} You can unfreeze it once nothing else is listed under it.` };
}

/** Every hour: looks at withdrawals on their way, and checks that every balance is the sum of its lines. */
export async function checkWallets(): Promise<void> {
  if (!paystackSecret()) return;
  const sql = db().sql;
  const open = await sql<Withdrawal>`
    SELECT w.*, o.reference, o.provider_ref, o.email FROM wallet_withdrawals w JOIN orders o ON o.id = w.order_id
    WHERE w.state IN ('sending', 'help') AND w.live = ${liveMoney()} ORDER BY random() LIMIT 20`;
  for (const w of open) {
    const refunds = w.provider_ref ? await listRefunds(w.provider_ref) : null;
    const found = refunds && mine(refunds, w);
    if (found) await follow(w, found);
    // A crash between "sending" and Paystack's answer leaves this. After an hour a person looks.
    else if (refunds && w.state === "sending" && Date.now() - new Date(w.changed_at).getTime() > 3600_000 && (await moveTo(w, ["sending"], "help", "Paystack doesn't list it"))) {
      await tell(STAFF, "A wallet withdrawal needs a person", [["Amount", naira(Number(w.kobo))], ["Payment", w.reference]], ["Paystack doesn't list this refund. Look for it there. If it didn't go, put the money back in the wallet on the staff page."]);
    }
  }
  const wrong = await sql<{ account_id: string | number; live: boolean; balance: string | number; log: string | number }>`
    SELECT w.account_id, w.live, w.balance_kobo AS balance, COALESCE(sum(e.kobo), 0) AS log FROM wallets w LEFT JOIN wallet_entries e ON e.account_id = w.account_id AND e.live = w.live
    WHERE w.frozen = '' GROUP BY w.account_id, w.live, w.balance_kobo HAVING w.balance_kobo <> COALESCE(sum(e.kobo), 0)`;
  for (const w of wrong) {
    await freeze(w.account_id, w.live, "The balance doesn't match the money log");
    await tell(STAFF, `Wallet frozen: account ${w.account_id}`, [["Balance", naira(Number(w.balance))], ["Money log", naira(Number(w.log))]], ["These must be equal. Somebody changed a balance by hand, or there is a fault. Nothing can leave this wallet until it is unfrozen."]);
  }
}

/** What the staff page shows: what is owed to customers in all, withdrawals to decide on, and frozen wallets. */
export async function walletDesk() {
  const sql = db().sql, live = liveMoney();
  const [{ owed, holders }] = await sql<{ owed: string | number; holders: number }>`SELECT COALESCE(sum(balance_kobo), 0) AS owed, count(*) FILTER (WHERE balance_kobo > 0)::int AS holders FROM wallets WHERE live = ${live}`;
  const withdrawals = await sql<Withdrawal & { detail: string; created_at: string }>`
    SELECT w.*, o.reference, o.email FROM wallet_withdrawals w JOIN orders o ON o.id = w.order_id WHERE w.live = ${live} ORDER BY w.state IN ('waiting', 'help') DESC, w.id DESC LIMIT 50`;
  const frozen = await sql<{ account_id: string | number; balance_kobo: string | number; frozen: string; email: string | null }>`
    SELECT w.account_id, w.balance_kobo, w.frozen, a.email FROM wallets w LEFT JOIN accounts a ON a.id = w.account_id WHERE w.live = ${live} AND w.frozen <> '' LIMIT 50`;
  return {
    on: walletEnabled(), owedKobo: Number(owed), holders,
    withdrawals: withdrawals.map((w) => ({ id: String(w.id), at: w.created_at, email: w.email, reference: w.reference, kobo: Number(w.kobo), state: w.state, detail: w.detail })),
    frozen: await Promise.all(frozen.map(async (w) => ({ payments: await paymentsIn(w.account_id), account: String(w.account_id), email: w.email ?? "deleted account", kobo: Number(w.balance_kobo), why: w.frozen }))),
  };
}
async function paymentsIn(account: string | number) {
  const all = await removable(account);
  return all && all.map((p) => ({ reference: p.order.reference, kobo: p.kobo, pending: p.pending, disputed: p.disputed }));
}
/** Staff's "The bank decided for us": the disputed payment stays in the wallet. */
export async function disputeWon(account: string, ref: string): Promise<boolean> {
  return (await db().sql`UPDATE orders SET metadata = metadata - 'disputed' WHERE reference = ${ref} AND metadata->>'buyer' = ${account}::text AND metadata->>'disputed' IS NOT NULL RETURNING id`).length > 0;
}
export async function unfreeze(account: string): Promise<boolean> {
  return (await db().sql`UPDATE wallets SET frozen = '' WHERE account_id::text = ${account}::text AND live = ${liveMoney()} AND frozen <> '' RETURNING account_id`).length > 0;
}
