import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { pg, world } from "./support/setup.mjs";

const LIVE_KEY = ["sk", "live", "unit"].join("_"); // made up, only shaped like a key
const load = async (name) => (await import(`../netlify/functions/${name}.mts`)).default;
const [wallet, init, billInit, webhook, verify, shop, account, adminWallet, adminDisco, hourly, invites] = await Promise.all(["wallet", "disco-initialize", "bills-initialize", "payments-webhook", "payments-verify", "shop", "account", "admin-wallet", "admin-disco", "wallet-check", "invites"].map(load));
const { openSession } = await import("../netlify/lib/account.mts");
const { sessionCookie } = await import("../netlify/lib/auth.mts");

test.beforeEach(async () => {
  Object.assign(process.env, {
    CONTEXT: "production", PAYSTACK_SECRET_KEY: LIVE_KEY, RESEND_API_KEY: "re_unit", ACCOUNTS: "on", INVITES: "", WALLET: "on", WALLET_APPROVED: "unit test", DISCO_FEE_NAIRA: "100", BILLS_FEES: "airtime=0, tv=100",
    ENA_ADMIN_PASSWORD: "unit", VTPASS_LIVE: "true", VTPASS_API_KEY: "unit", VTPASS_SECRET_KEY: "unit", VTPASS_PUBLIC_KEY: "unit",
  });
  delete process.env.PAYSTACK_WEBHOOK_SECRET;
  Object.assign(world, { transactions: {}, refunds: [], refundAnswer: "pending", paystackDown: false, calls: [], emails: [], vtpass: { balance: 1e6, sold: {}, answer: "delivered" } });
  await pg.exec("ALTER TABLE wallet_entries DISABLE TRIGGER wallet_entries_keep; DELETE FROM wallet_entries; ALTER TABLE wallet_entries ENABLE TRIGGER wallet_entries_keep; DELETE FROM wallet_withdrawals; DELETE FROM wallets; DELETE FROM rewards; DELETE FROM saving_pages; DELETE FROM orders; DELETE FROM accounts; DELETE FROM account_codes");
});

const call = async (fn, path, body, key) => {
  const res = await fn(new Request(`https://preview.test${path}`, { method: body ? "POST" : "GET", body: body && JSON.stringify(body), headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) } }), { geo: { country: { code: "NG" } } });
  return { status: res.status, ...(await res.json()) };
};
const event = (name, data) => {
  const raw = JSON.stringify({ event: name, data });
  return webhook(new Request("https://preview.test/x", { method: "POST", body: raw, headers: { "x-paystack-signature": createHmac("sha512", LIVE_KEY).update(raw).digest("hex") } }));
};
const settle = (ref) => { world.transactions[ref].status = "success"; return event("charge.success", { reference: ref }); };
const staff = async (body, fn = adminWallet) => (await fn(new Request("https://www.enapoint.com/api/admin/wallet", { method: body ? "POST" : "GET", body: body && JSON.stringify(body), headers: { cookie: sessionCookie().split(";")[0] } }))).json();
const held = async (key) => (await call(wallet, "/api/wallet", null, key)).balanceKobo / 100;
const signIn = (email = "ada@example.com") => openSession(email);
const open = (key, amountNaira) => call(wallet, "/api/wallet/topup", { amountNaira }, key);
async function filled(naira = 10000, email) { const key = await signIn(email); const { reference } = await open(key, naira); await settle(reference); return { key, reference }; }
let taps = 0;
const token = (more = {}) => ({ disco: "abuja-electric", type: "prepaid", meterNumber: "1111111111111", amountNaira: 5000, email: "ada@example.com", phone: "08030000001", from: "wallet", tap: `tap-000000000000-${taps++}`, payKobo: 510000, ...more });
const buy = (key, more) => call(init, "/api/disco/initialize", token(more), key);
const receipt = async (ref) => (await verify(new Request("https://preview.test/"), { params: { reference: ref } })).json();
const sold = () => world.calls.filter((c) => c.url.endsWith("/api/pay")).length;
const sent = () => world.calls.filter((c) => c.url.endsWith("/refund")).map((c) => JSON.parse(c.body));
async function withdraw(key, naira) {
  await pg.query("UPDATE account_codes SET minute = -id");
  await call(wallet, "/api/wallet/code", {}, key);
  const code = /^\d{6}/.exec(world.emails.filter((e) => /^\d{6}/.test(e.subject)).at(-1).subject)[0];
  return call(wallet, "/api/wallet/withdraw", { code, balanceKobo: naira * 100 }, key);
}
const waiting = async () => (await staff()).withdrawals.filter((w) => w.state === "waiting");
const refundDue = (ref) => pg.query("UPDATE orders SET metadata = jsonb_set(metadata, '{disco,state}', '\"refund-due\"') WHERE reference = $1", [ref]);

test("off, or without the written yes: no money comes in or is spent, but it can still be taken out", async () => {
  const { key } = await filled(5000);
  for (const off of [{ WALLET: "" }, { WALLET_APPROVED: "" }, { ACCOUNTS: "" }]) {
    Object.assign(process.env, { WALLET: "on", WALLET_APPROVED: "unit test", ACCOUNTS: "on", ...off });
    assert.equal((await call(shop, "/api/shop")).wallet, null);
    assert.equal((await open(key, 5000)).status, 503);
    assert.equal((await buy(key, { amountNaira: 1000, payKobo: 110000 })).status, 503);
  }
  assert.equal(await held(key), 5000);
  assert.equal((await withdraw(key, 5000)).status, 201);
  assert.equal((await call(wallet, "/api/wallet", null)).status, 401);
});

test("a top-up counts once, only after Paystack confirms it, and only for its own account", async () => {
  const key = await signIn(), other = await signIn("bola@example.com");
  const { reference } = await open(key, 10000);
  assert.equal(await held(key), 0);
  await event("charge.success", { reference }); // Paystack's own API still says it isn't paid
  assert.equal(await held(key), 0);
  await Promise.all([settle(reference), settle(reference), receipt(reference), settle(reference)]);
  assert.deepEqual([await held(key), await held(other)], [10000, 0]);
  assert.equal((await receipt(reference)).wallet, true);
  world.transactions[(await open(key, 5000)).reference].amount = 100;
  await settle(Object.keys(world.transactions).at(-1));
  assert.equal(await held(key), 10000, "a different amount is not accepted");
});

test("limits: 20,000 at a time, 50,000 held and in one day", async () => {
  const key = await signIn();
  for (const bad of [999, 20001, 1500.5, "x", -5000, null]) assert.equal((await open(key, bad)).status, 400);
  await settle((await open(key, 20000)).reference); await settle((await open(key, 20000)).reference);
  assert.equal((await open(key, 20000)).status, 409);
  await open(key, 10000);
  assert.equal((await open(key, 1000)).status, 409, "a page that is open counts");
  await pg.query("UPDATE orders SET created_at = created_at - interval '2 hours'");
  await buy(key, { amountNaira: 20000, payKobo: 2010000 });
  assert.equal((await open(key, 20000)).status, 409, "spending doesn't make room for more on the same day");
});

test("paying from the wallet: one tap is one payment, however often it is sent", async () => {
  const { key } = await filled(12000);
  const body = token();
  const all = await Promise.all(Array.from({ length: 5 }, () => call(init, "/x", body, key)));
  const refs = new Set(all.map((r) => r.reference));
  assert.deepEqual([refs.size, all.every((r) => r.status === 201 && r.paid)], [1, true]);
  assert.equal((await call(init, "/x", body, key)).reference, [...refs][0]);
  assert.deepEqual([await held(key), sold()], [6900, 1]);
  assert.equal((await receipt([...refs][0])).disco.token, "2636-2054-4059-8275-7802");
  assert.equal((await call(init, "/x", { ...body, amountNaira: 6000, payKobo: 610000 }, key)).reference, [...refs][0], "a used tap buys nothing new");
  assert.equal(sold(), 1);
});

test("a wallet never goes below zero, also with many purchases at once", async () => {
  const { key } = await filled(12000);
  const all = await Promise.all(Array.from({ length: 6 }, () => buy(key)));
  assert.equal(all.filter((r) => r.status === 201).length, 2);
  assert.ok(all.filter((r) => r.status !== 201).every((r) => r.status === 409 && /can't pay/.test(r.error)));
  assert.deepEqual([await held(key), sold()], [1800, 2]);
});

test("the wallet pays only what was shown, for the person signed in", async () => {
  const { key } = await filled(12000);
  assert.equal((await buy(key, { payKobo: 500000 })).status, 409);
  assert.equal((await buy(key, { payKobo: undefined })).status, 409);
  assert.equal((await buy(key, { tap: "short" })).status, 400);
  assert.equal((await buy(undefined)).status, 401);
  assert.equal((await buy(await signIn("bola@example.com"))).status, 409);
  const tv = await call(billInit, "/x", { service: "dstv", account: "1212121212", plan: "dstv-padi", email: "ada@example.com", phone: "08030000001", totalKobo: 450000, from: "wallet", tap: "tap-tv-0000000000", payKobo: 450000 }, key);
  assert.equal(tv.status, 201);
  assert.deepEqual([await held(key), sold()], [7500, 1]);
  assert.equal(world.calls.filter((c) => c.url.endsWith("/transaction/initialize")).length, 1, "only the top-up opened a payment page");
});

test("an undelivered order's money goes back to the wallet once, after the owner approves", async () => {
  const { key } = await filled(10000);
  world.vtpass.answer = "refused";
  const { reference } = await buy(key);
  assert.equal(await held(key), 4900);
  await refundDue(reference);
  assert.equal(await held(key), 4900, "nothing moves without approval");
  const approve = () => staff({ reference, action: "approve-refund" }, adminDisco);
  const r = await Promise.all([approve(), approve()]);
  assert.match(r[0].reply + r[1].reply, /in the customer's wallet/);
  assert.equal(await held(key), 10000);
  assert.deepEqual([sent().length, (await receipt(reference)).disco.state], [0, "refunded"]);
});

test("a card payment's refund goes to the wallet only when the buyer asks", async () => {
  const key = await signIn(), other = await signIn("bola@example.com");
  world.vtpass.answer = "refused";
  const card = { from: undefined, tap: undefined, payKobo: undefined };
  const { reference } = await buy(key, card);
  await settle(reference);
  const ask = (k) => call(wallet, "/api/wallet/refund", { reference }, k);
  assert.equal((await ask(key)).status, 409, "not before it is due");
  await refundDue(reference);
  assert.equal((await ask(other)).status, 409);
  assert.equal((await ask(key)).status, 200);
  await staff({ reference, action: "approve-refund" }, adminDisco);
  assert.deepEqual([await held(key), sent().length], [5100, 0]);
  // A guest's order that used the same email isn't the account's to take.
  const guest = await call(init, "/x", token(card));
  await settle(guest.reference); await refundDue(guest.reference);
  assert.equal((await call(wallet, "/api/wallet/refund", { reference: guest.reference }, key)).status, 409);
  // It can then be taken out to the card it came from.
  await withdraw(key, 5100);
  const [w] = await waiting();
  await staff({ id: w.id, action: "approve" });
  assert.deepEqual(sent().map((r) => [r.transaction, r.amount]), [[String(world.transactions[reference].id), 510000]]);
});

test("a withdrawal needs its own code, leaves the wallet at once and is sent only after approval, once", async () => {
  const { key, reference } = await filled(10000);
  await buy(key);
  assert.equal((await call(wallet, "/api/wallet/withdraw", { code: "000000", balanceKobo: 490000 }, key)).status, 403);
  assert.equal((await withdraw(key, 4000)).status, 409, "the balance they saw has changed");
  assert.equal((await withdraw(key, 4900)).status, 201);
  assert.deepEqual([await held(key), sent().length], [0, 0]);
  assert.equal((await call(wallet, "/api/wallet", null, key)).leavingKobo, 490000);
  const [w] = await waiting();
  assert.equal((await adminWallet(new Request("https://x.test/api/admin/wallet", { method: "POST", body: JSON.stringify({ id: w.id, action: "approve" }) }))).status, 401);
  await Promise.all([staff({ id: w.id, action: "approve" }), staff({ id: w.id, action: "approve" })]);
  await staff({ id: w.id, action: "approve" });
  assert.deepEqual(sent().map((r) => [r.transaction, r.amount]), [[String(world.transactions[reference].id), 490000]]);
  assert.equal((await staff({ id: w.id, action: "return" })).ok, false, "it can't be put back as well");
  world.refunds[0].status = "processed";
  await event("refund.processed", { transaction_reference: reference });
  assert.equal((await staff()).withdrawals[0].state, "sent");
  assert.equal((await staff()).frozen.length, 0, "our own refund doesn't freeze the wallet");
  assert.ok(world.emails.some((e) => /on its way back/.test(e.subject)));
});

test("money goes back to the payments it came from, never more than each one was", async () => {
  const { key, reference: first } = await filled(10000);
  const { reference: second } = await open(key, 5000);
  await settle(second);
  await buy(key);
  await withdraw(key, 9900);
  for (const w of await waiting()) await staff({ id: w.id, action: "approve" });
  const id = (ref) => String(world.transactions[ref].id);
  assert.deepEqual(sent().map((r) => [r.transaction, r.amount]).sort(), [[id(first), 490000], [id(second), 500000]].sort());
});

test("when Paystack's answer is lost, a withdrawal is looked for and never sent again", async () => {
  const { key } = await filled(5000);
  await withdraw(key, 5000);
  const [w] = await waiting();
  world.refundAnswer = "lost";
  assert.equal((await staff({ id: w.id, action: "approve" })).ok, false);
  assert.equal((await staff()).withdrawals[0].state, "help");
  await staff({ id: w.id, action: "approve" });
  assert.equal((await staff({ id: w.id, action: "return" })).ok, false, "Paystack has it");
  assert.equal(sent().length, 1);
  world.refunds[0].status = "processed";
  await hourly();
  assert.equal((await staff()).withdrawals[0].state, "sent");
  assert.equal(await held(key), 0);
});

test("a withdrawal Paystack refuses waits again, or is put back in the wallet once", async () => {
  const { key } = await filled(5000);
  await withdraw(key, 5000);
  const [w] = await waiting();
  world.refundAnswer = "low balance";
  assert.equal((await staff({ id: w.id, action: "approve" })).ok, false);
  assert.match((await waiting())[0].detail, /Insufficient balance/);
  await Promise.all([staff({ id: w.id, action: "return" }), staff({ id: w.id, action: "return" })]);
  assert.equal(await held(key), 5000);
  world.refundAnswer = "pending";
  assert.equal((await withdraw(key, 5000)).status, 201, "the same payment can take it again");
});

test("a disputed top-up, or one refunded in Paystack by hand, stops the wallet until a person has looked", async () => {
  const { key, reference } = await filled(10000);
  await event("charge.dispute.create", { transaction: { reference } });
  assert.equal((await buy(key)).status, 409);
  assert.equal((await withdraw(key, 10000)).status, 409);
  assert.equal((await open(key, 1000)).status, 409);
  const [f] = (await staff()).frozen;
  assert.match(f.why, /disputed/);
  assert.equal((await staff({ id: f.account, action: "unfreeze" })).ok, true);
  assert.equal((await buy(key)).status, 201);
  world.refunds.push({ transaction: world.transactions[reference].id, amount: 1000000, status: "processed", merchant_note: "by hand" });
  await event("refund.processed", { transaction_reference: reference });
  assert.equal((await staff()).frozen.length, 1);
});

test("the money log can't be changed, and a balance changed by hand freezes the wallet", async () => {
  const { key } = await filled(10000);
  await assert.rejects(pg.query("UPDATE wallet_entries SET kobo = 5"), /never changed/);
  await assert.rejects(pg.query("DELETE FROM wallet_entries"), /never changed/);
  await hourly();
  assert.equal((await staff()).frozen.length, 0);
  await pg.query("UPDATE wallets SET balance_kobo = 9999900");
  await hourly();
  assert.match((await staff()).frozen[0].why, /doesn't match/);
  assert.equal((await buy(key)).status, 409);
});

test("test money never becomes real money", async () => {
  const { key } = await filled(10000);
  await pg.query("UPDATE orders SET metadata = jsonb_set(metadata, '{live}', 'false')");
  Object.assign(process.env, { CONTEXT: "deploy-preview", PAYSTACK_SECRET_KEY: ["sk", "test", "unit"].join("_"), VTPASS_LIVE: "false" });
  assert.equal(await held(key), 0);
  assert.equal((await buy(key)).status, 409);
});

test("an account with money in it can't be deleted, and history shows every line", async () => {
  const { key } = await filled(10000);
  await buy(key);
  const page = await call(wallet, "/api/wallet", null, key);
  assert.deepEqual(page.entries.map((e) => [e.kind, e.kobo]), [["spend", -510000], ["topup", 1000000]]);
  const del = async () => {
    await pg.query("UPDATE account_codes SET minute = -id");
    const { sendCode } = await import("../netlify/lib/account.mts");
    await sendCode("ada@example.com", "delete", "");
    return call(account, "/api/account/delete", { email: "ada@example.com", code: /^\d{6}/.exec(world.emails.at(-1).subject)[0] });
  };
  assert.match((await del()).error, /still has money/);
  await withdraw(key, 4900);
  assert.match((await del()).error, /on its way/);
  const [w] = await waiting();
  world.refundAnswer = "processed";
  await staff({ id: w.id, action: "approve" });
  assert.equal((await del()).status, 200);
  assert.equal((await pg.query("SELECT count(*)::int AS n FROM wallet_entries")).rows[0].n, 3, "the records stay");
});

test("an invite discount works with the wallet, and lowers what the wallet pays", async () => {
  process.env.INVITES = "on";
  const { code } = await call(invites, "/api/invites", null, await signIn("bola@example.com"));
  const { key } = await filled(10000);
  assert.equal((await buy(key, { invite: code, savingKobo: 10000, payKobo: 500000 })).status, 201);
  assert.equal(await held(key), 5000);
});

/* ---------------------------------------------------------------- found by review */
const cardOrder = async (key, more) => {
  world.vtpass.answer = "refused";
  const { reference } = await buy(key, { from: undefined, tap: undefined, payKobo: undefined, ...more });
  await settle(reference); await refundDue(reference);
  return reference;
};
const approveOrder = (reference) => staff({ reference, action: "approve-refund" }, adminDisco);

test("a payment that was already sent back by hand isn't put in the wallet as well", async () => {
  const key = await signIn(), reference = await cardOrder(key);
  await call(wallet, "/api/wallet/refund", { reference }, key);
  world.paystackDown = true;
  await approveOrder(reference);
  world.paystackDown = false;
  assert.equal(await held(key), 0, "Paystack couldn't be asked");
  world.refunds.push({ transaction: world.transactions[reference].id, amount: 510000, status: "processed" });
  await approveOrder(reference);
  assert.equal(await held(key), 0);
  const { disco } = await receipt(reference);
  assert.deepEqual([disco.state, disco.wallet], ["refunded", undefined], "the customer is told it went to the card");
  await event("refund.processed", { transaction_reference: reference });
  assert.equal((await staff()).frozen.length, 0);
});

test("a disputed payment is not refunded to the wallet or the card, and staff are told once", async () => {
  const key = await signIn(), chosen = await cardOrder(key), other = await cardOrder(key);
  await call(wallet, "/api/wallet/refund", { reference: chosen }, key);
  for (const r of [chosen, chosen, other]) await event("charge.dispute.create", { transaction: { reference: r } });
  assert.equal(world.emails.filter((e) => /disputed/.test(e.subject)).length, 2);
  assert.equal((await call(wallet, "/api/wallet/refund", { reference: other }, key)).status, 409);
  for (const r of [chosen, other]) assert.match((await approveOrder(r)).reply, /dispute/);
  assert.deepEqual([await held(key), sent().length], [0, 0]);
});

test("a withdrawal with a lost answer can't be put back for an hour, and one that goes out after that freezes the wallet", async () => {
  const { key, reference } = await filled(5000);
  await withdraw(key, 5000);
  const [w] = await waiting();
  world.refundAnswer = "lost";
  await staff({ id: w.id, action: "approve" });
  const [late] = world.refunds.splice(0); // Paystack's list doesn't show it yet
  assert.equal((await staff({ id: w.id, action: "return" })).ok, false);
  await pg.query("UPDATE wallet_withdrawals SET changed_at = now() - interval '2 hours'");
  assert.equal((await staff({ id: w.id, action: "return" })).ok, true);
  assert.equal(await held(key), 5000);
  world.refunds.push({ ...late, status: "processed" });
  await event("refund.processed", { transaction_reference: reference });
  assert.equal((await staff()).frozen.length, 1);
  assert.ok(world.emails.some((e) => /Wallet frozen/.test(e.subject)));
  assert.equal((await buy(key, { amountNaira: 1000, payKobo: 110000 })).status, 409);
});

test("a payment the bank took back can be taken out of a frozen wallet, once, and the rest works again", async () => {
  const { key, reference: gone } = await filled(10000);
  await settle((await open(key, 5000)).reference);
  const [{ account_id: account }] = (await pg.query("SELECT account_id FROM wallets")).rows;
  const remove = () => staff({ id: String(account), reference: gone, action: "remove" });
  assert.equal((await remove()).ok, false, "only while it is frozen");
  await buy(key);
  await event("charge.dispute.create", { transaction: { reference: gone } });
  assert.deepEqual((await staff()).frozen[0].payments.map((p) => p.kobo), [1000000]);
  const all = await Promise.all([remove(), remove()]);
  assert.equal(all.filter((r) => r.ok).length, 1);
  assert.equal(await held(key), 0, "9,900 was left, so ENA loses only what was spent");
  await event("charge.dispute.remind", { transaction: { reference: gone } });
  await staff({ id: String(account), action: "unfreeze" });
  await event("charge.dispute.remind", { transaction: { reference: gone } });
  assert.equal((await staff()).frozen.length, 0, "settled, so it doesn't freeze again");
  await settle((await open(key, 2000)).reference);
  assert.equal((await withdraw(key, 2000)).status, 201);
});

test("after 'nothing was taken', that tap can never pay, even when an earlier send is still running", async () => {
  const { key } = await filled(12000);
  const body = token();
  // The first send is still talking to the supplier while the second gets its answer.
  const { onlyOnce } = await import("../netlify/lib/buyer.mts");
  const { fail } = await import("../netlify/lib/http.mts");
  const [{ account_id }] = (await pg.query("SELECT account_id FROM wallets")).rows;
  const buyer = { account: String(account_id), tap: body.tap, payKobo: 510000 };
  const refused = await onlyOnce(buyer, async () => fail("no", 503));
  assert.equal(refused.status, 409);
  const slow = await call(init, "/x", body, key);
  assert.deepEqual([slow.status, await held(key), sold()], [409, 12000, 0]);
  // And the other way round: the first send pays while the second is about to say no.
  const next = token();
  const late = await onlyOnce({ ...buyer, tap: next.tap }, async () => { await call(init, "/x", next, key); return fail("no", 409); });
  assert.equal(late.status, 201);
  assert.deepEqual([await held(key), sold()], [6900, 1]);
});

test("asking what became of a tap never buys", async () => {
  const { key } = await filled(12000);
  const lost = token();
  await call(init, "/x", lost, key);
  assert.equal((await call(init, "/x", { ...lost, check: true }, key)).status, 201);
  const never = token();
  assert.equal((await call(init, "/x", { ...never, check: true }, key)).status, 409);
  assert.equal((await call(init, "/x", never, key)).status, 409, "and it can't pay later");
  assert.deepEqual([await held(key), sold()], [6900, 1]);
});

test("the limit holds when many top-ups are asked for at once", async () => {
  const key = await signIn();
  const all = await Promise.all(Array.from({ length: 8 }, () => open(key, 20000)));
  for (const r of all) if (r.reference) await settle(r.reference);
  assert.ok(await held(key) <= 50000);
});

test("a withdrawal that got stuck on its way is reported to staff", async () => {
  const { key } = await filled(5000);
  await withdraw(key, 5000);
  await pg.query("UPDATE wallet_withdrawals SET state = 'sending', changed_at = now() - interval '2 hours'");
  await hourly(); await hourly();
  assert.equal(world.emails.filter((e) => /withdrawal needs a person/.test(e.subject)).length, 1);
});

test("an invite reward for a purchase from a wallet goes away when the wallet's money is taken back", async () => {
  process.env.INVITES = "on";
  const { code } = await call(invites, "/api/invites", null, await signIn("bola@example.com"));
  const { key, reference } = await filled(10000);
  const bought = await buy(key, { invite: code, savingKobo: 10000, payKobo: 500000 });
  await pg.query("INSERT INTO rewards (account_id, order_id, state, ready_at) SELECT a.id, o.id, 'ready', now() FROM accounts a, orders o WHERE a.email = 'bola@example.com' AND o.reference = $1", [bought.reference]);
  await event("charge.dispute.create", { transaction: { reference } });
  assert.equal((await pg.query("SELECT state FROM rewards")).rows[0].state, "void");
});

test("a payment isn't taken out of a frozen wallet while an undelivered purchase may still pay into it", async () => {
  const { key, reference: gone } = await filled(10000);
  world.vtpass.answer = "refused";
  const { reference } = await buy(key);
  await refundDue(reference);
  await event("charge.dispute.create", { transaction: { reference: gone } });
  const { account } = (await staff()).frozen[0];
  const remove = () => staff({ id: account, reference: gone, action: "remove" });
  assert.match((await remove()).reply, /isn't delivered yet/);
  await approveOrder(reference);
  assert.equal((await remove()).ok, true);
  assert.equal(await held(key), 0, "the bank returned all 10,000");
});

test("only the part that went back outside the wallet is taken out, and the rest can still be withdrawn", async () => {
  const { key, reference } = await filled(20000);
  await buy(key, { amountNaira: 14900, payKobo: 1500000 });
  await withdraw(key, 5000);
  const [w] = await waiting();
  world.refundAnswer = "lost";
  await staff({ id: w.id, action: "approve" });
  const [late] = world.refunds.splice(0);
  await pg.query("UPDATE wallet_withdrawals SET changed_at = now() - interval '2 hours'");
  await staff({ id: w.id, action: "return" });
  await settle((await open(key, 20000)).reference);
  world.refunds.push({ ...late, status: "processed" });
  await event("refund.processed", { transaction_reference: reference });
  const [f] = (await staff()).frozen;
  assert.deepEqual(f.payments, [{ reference, kobo: 500000, pending: false, disputed: false }]);
  assert.equal((await staff({ id: f.account, reference, action: "remove" })).ok, true);
  assert.equal(await held(key), 20000);
  assert.deepEqual((await staff()).frozen[0].payments, []);
  await staff({ id: f.account, action: "unfreeze" });
  await event("refund.processed", { transaction_reference: reference });
  assert.equal((await staff()).frozen.length, 0);
  assert.equal((await withdraw(key, 20000)).status, 201);
});

test("a dispute stops a card refund that was approved but not sent yet", async () => {
  const key = await signIn(), reference = await cardOrder(key);
  world.refundAnswer = "low balance";
  await approveOrder(reference);
  world.refundAnswer = "pending";
  await event("charge.dispute.create", { transaction: { reference } });
  await pg.query("UPDATE orders SET metadata = jsonb_set(metadata, '{disco,checkedAt}', '\"2026-01-01T00:00:00.000Z\"')");
  const { supplyWaiting } = await import("../netlify/lib/disco.mts");
  const before = sent().length;
  await supplyWaiting();
  assert.deepEqual([sent().length, world.refunds.length], [before, 0]);
});

test("the app can ask about a lost payment when the wallet and the shop are switched off", async () => {
  const { key } = await filled(12000);
  const lost = token(), never = token();
  await call(init, "/x", lost, key);
  Object.assign(process.env, { WALLET: "", DISCO_FEE_NAIRA: "" });
  assert.equal((await call(init, "/x", { ...lost, check: true }, key)).status, 201);
  assert.equal((await call(init, "/x", { ...never, check: true }, key)).status, 409);
  assert.equal((await call(init, "/x", { ...never, check: true })).status, 401);
});

test("staff are told when only part of a payment was sent back by hand", async () => {
  const key = await signIn(), reference = await cardOrder(key);
  await call(wallet, "/api/wallet/refund", { reference }, key);
  world.refunds.push({ transaction: world.transactions[reference].id, amount: 10000, status: "processed" });
  const r = await approveOrder(reference);
  assert.deepEqual([r.ok, /Part of this payment/.test(r.reply), await held(key)], [false, true, 0]);
});

test("a withdrawal of a disputed payment can't be approved, and the dispute keeps the wallet frozen", async () => {
  const { key, reference } = await filled(10000);
  await withdraw(key, 10000);
  await event("charge.dispute.create", { transaction: { reference } });
  const [{ account }] = (await staff()).frozen, [w] = await waiting();
  await staff({ id: account, action: "unfreeze" });
  assert.match((await staff({ id: w.id, action: "approve" })).reply, /dispute/);
  assert.equal(sent().length, 0);
  await event("charge.dispute.remind", { transaction: { reference } });
  assert.equal((await staff()).frozen.length, 1);
  await staff({ id: w.id, action: "return" });
  assert.equal((await staff({ id: account, reference, action: "remove" })).ok, true);
  assert.equal(await held(key), 0);
});

test("a double Take out leaves the customer's other money alone", async () => {
  const { key, reference: gone } = await filled(10000);
  await settle((await open(key, 20000)).reference);
  await event("charge.dispute.create", { transaction: { reference: gone } });
  const [{ account }] = (await staff()).frozen;
  await Promise.all(Array.from({ length: 6 }, () => staff({ id: account, reference: gone, action: "remove" })));
  assert.equal(await held(key), 20000);
});

test("when the bank decides for ENA the money stays, and the payment isn't offered again", async () => {
  const { key, reference } = await filled(10000);
  await event("charge.dispute.create", { transaction: { reference } });
  const [{ account }] = (await staff()).frozen;
  assert.equal((await staff({ id: account, reference, action: "won" })).ok, true);
  assert.deepEqual((await staff()).frozen[0].payments, []);
  await staff({ id: account, action: "unfreeze" });
  assert.equal(await held(key), 10000);
});

test("a withdrawal that staff finished by hand isn't taken from the customer again", async () => {
  const { key, reference } = await filled(10000);
  await buy(key);
  await withdraw(key, 4900);
  const [w] = await waiting();
  world.refundAnswer = "failed";
  await staff({ id: w.id, action: "approve" });
  await staff({ id: w.id, action: "sent" });
  world.refunds.push({ transaction: world.transactions[reference].id, amount: 490000, status: "processed", merchant_note: "by hand" });
  await event("refund.processed", { transaction_reference: reference });
  assert.equal((await staff()).frozen.length, 0);
});

test("a refund made by hand is taken out only once Paystack has finished it", async () => {
  const { key, reference } = await filled(10000);
  const byHand = { transaction: world.transactions[reference].id, amount: 300000, status: "pending", merchant_note: "by hand" };
  world.refunds.push(byHand);
  await event("refund.pending", { transaction_reference: reference });
  const [f] = (await staff()).frozen, remove = () => staff({ id: f.account, reference, action: "remove" });
  assert.equal(f.payments[0].pending, true);
  assert.equal((await remove()).ok, false);
  byHand.status = "processed";
  assert.equal((await remove()).ok, true);
  assert.equal(await held(key), 7000);
});

test("an order whose money went back by hand in two parts is finished", async () => {
  const key = await signIn(), reference = await cardOrder(key);
  await call(wallet, "/api/wallet/refund", { reference }, key);
  const half = () => world.refunds.push({ transaction: world.transactions[reference].id, amount: 255000, status: "processed" });
  half(); await approveOrder(reference); half();
  await event("refund.processed", { transaction_reference: reference });
  assert.equal((await receipt(reference)).disco.state, "refunded");
  assert.equal(await held(key), 0);
});
