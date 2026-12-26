import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { pg, world } from "./support/setup.mjs";

const LIVE_KEY = ["sk", "live", "unit"].join("_"); // made up, only shaped like a key
const load = async (name) => (await import(`../netlify/functions/${name}.mts`)).default;
const [check, init, billCheck, billInit, webhook, verify, shop, invites, hourly] = await Promise.all(["meter-check", "disco-initialize", "bills-check", "bills-initialize", "payments-webhook", "payments-verify", "shop", "invites", "invites-check"].map(load));
const { openSession, deleteAccount } = await import("../netlify/lib/account.mts");
const { approveRefund } = await import("../netlify/lib/disco.mts");

test.beforeEach(async () => {
  Object.assign(process.env, {
    CONTEXT: "production", PAYSTACK_SECRET_KEY: LIVE_KEY, RESEND_API_KEY: "re_unit", ACCOUNTS: "on", INVITES: "on", DISCO_FEE_NAIRA: "100", BILLS_FEES: "airtime=0, data=0, tv=100, internet=100, exam=100",
    VTPASS_LIVE: "true", VTPASS_API_KEY: "unit", VTPASS_SECRET_KEY: "unit", VTPASS_PUBLIC_KEY: "unit",
  });
  delete process.env.PAYSTACK_WEBHOOK_SECRET;
  Object.assign(world, { transactions: {}, refunds: [], refundAnswer: "pending", paystackDown: false, calls: [], emails: [], vtpass: { balance: 1e6, sold: {}, answer: "delivered" } });
  await pg.query("DELETE FROM orders"); await pg.query("DELETE FROM accounts"); await pg.query("DELETE FROM saving_pages");
});

const call = async (fn, body, key) => {
  const res = await fn(new Request("https://preview.test/x", { method: body ? "POST" : "GET", body: body && JSON.stringify(body), headers: key ? { authorization: `Bearer ${key}` } : {} }), { geo: { country: { code: "NG" } } });
  return { status: res.status, ...(await res.json()) };
};
const METER = "1111111111111";
const token = (more = {}) => ({ disco: "abuja-electric", type: "prepaid", meterNumber: METER, amountNaira: 5000, email: "friend@example.com", phone: "08030000001", ...more });
const tv = (more = {}) => ({ service: "dstv", account: "1212121212", plan: "dstv-padi", email: "friend@example.com", phone: "08030000001", totalKobo: 450000, ...more });
const event = (name, data) => {
  const raw = JSON.stringify({ event: name, data });
  return webhook(new Request("https://preview.test/x", { method: "POST", body: raw, headers: { "x-paystack-signature": createHmac("sha512", LIVE_KEY).update(raw).digest("hex") } }));
};
const settle = (ref, card = "") => { Object.assign(world.transactions[ref], { status: "success", ...(card ? { authorization: { channel: "card", signature: card } } : {}) }); return event("charge.success", { reference: ref }); };
const days = (ref, n) => pg.query("UPDATE orders SET paid_at = paid_at - $2::interval, metadata = jsonb_set(metadata, '{disco,checkedAt}', to_jsonb($3::text)) WHERE reference = $1", [ref, `${n} days`, new Date(Date.now() - n * 864e5).toISOString()]);
const orderOf = async (ref) => (await pg.query("SELECT * FROM orders WHERE reference = $1", [ref])).rows[0];
const why = async () => (await pg.query("SELECT event FROM payment_events WHERE provider = 'invites' ORDER BY id DESC LIMIT 1")).rows[0]?.event;

async function inviter(email = "ada@example.com") { const key = await openSession(email); return { key, code: (await call(invites, null, key)).code }; }
/** A friend's first purchase with this code, paid, delivered and `old` days ago. */
async function friendBuys(code, more = {}, old = 4, card = "") {
  const r = await call(init, token({ invite: code, savingKobo: 10000, ...more }));
  assert.equal(r.status, 201, r.error);
  await settle(r.reference, card);
  await days(r.reference, old);
  return r.reference;
}
/** The inviter with one discount ready. The friend's order then belongs to other details, so the same test meter can be used again. */
async function rewarded() {
  const a = await inviter();
  const ref = await friendBuys(a.code);
  await hourly();
  assert.equal((await call(invites, null, a.key)).ready, 1);
  await pg.query("UPDATE orders SET meter_number = '999999' WHERE reference = $1", [ref]);
  return a;
}
const mine = (more) => token({ email: "ada@example.com", phone: "08030000009", ...more });

test("off, nothing changes: no code, no discount, and the shop doesn't mention it", async () => {
  const a = await inviter();
  for (const off of [{ INVITES: "" }, { ACCOUNTS: "" }, { DISCO_FEE_NAIRA: "50", BILLS_FEES: "tv=50" }]) {
    Object.assign(process.env, { INVITES: "on", ACCOUNTS: "on", DISCO_FEE_NAIRA: "100", ...off });
    assert.equal((await call(shop)).invites, null);
    assert.equal((await call(invites, null, a.key)).status, 503);
    assert.equal((await call(check, token({ invite: a.code }))).savingKobo, undefined);
    assert.equal((await call(init, token({ invite: a.code, savingKobo: 10000 }))).status, 409);
  }
  assert.deepEqual(Object.keys(world.transactions), []);
});

test("a friend pays ₦100 less, ENA's fee carries it, and the supplier is paid the same", async () => {
  const a = await inviter();
  assert.match(a.code, /^[A-Z2-9]{7}$/);
  assert.equal((await inviter()).code, a.code, "the code stays the same");
  const q = await call(check, token({ invite: ` ${a.code.toLowerCase()} ` }));
  assert.deepEqual([q.totalKobo, q.serviceChargeKobo, q.savingKobo, q.savingWhy], [510000, 10000, 10000, "friend"]);
  assert.doesNotMatch(JSON.stringify(q), /ada@/);
  const { reference } = await call(init, token({ invite: a.code, savingKobo: q.savingKobo }));
  assert.equal(world.transactions[reference].amount, 500000);
  await settle(reference);
  const o = await orderOf(reference);
  assert.deepEqual([Number(o.amount_kobo), Number(o.service_charge_kobo), o.metadata.disco.state], [500000, 0, "delivered"]);
  assert.equal(Object.values(world.vtpass.sold)[0].amount, 5000);
});

test("what is paid is what was shown: a discount is never added or dropped quietly", async () => {
  const a = await inviter();
  const plain = await call(init, token({ invite: a.code }));
  assert.equal(world.transactions[plain.reference].amount, 510000);
  for (const savingKobo of [5000, 20000, 510000, -10000]) assert.equal((await call(init, token({ invite: a.code, savingKobo }))).status, 409);
  assert.equal((await call(init, token({ savingKobo: 10000 }))).status, 409);
  assert.equal((await call(init, token({ invite: "NOTACODE", savingKobo: 10000 }))).status, 409);
});

test("TV counts, but airtime, small purchases and purchases without the full fee don't", async () => {
  const a = await inviter();
  assert.equal((await call(billCheck, tv({ invite: a.code }))).savingKobo, 10000);
  const { reference } = await call(billInit, tv({ invite: a.code, savingKobo: 10000 }));
  assert.equal(world.transactions[reference].amount, 440000);
  for (const no of [{ service: "mtn", account: "08030000001", amountNaira: 2000 }, { service: "gotv", plan: "gotv-lite", account: "1212121212" }, { service: "spectranet", plan: "vt-1000", account: "08030000001" }, { service: "waec", plan: "waecdirect" }]) {
    const q = await call(billCheck, { ...no, invite: a.code, email: "friend@example.com", phone: "08030000001" });
    assert.equal(q.savingKobo, undefined, no.service);
    assert.match(q.inviteProblem, /works on electricity/);
    assert.ok(q.totalKobo > 0, "the purchase itself goes on");
  }
});

test("only somebody new gets it: no paid order before with the same meter, phone or inbox", async () => {
  const a = await inviter();
  const first = await call(init, token());
  assert.equal((await call(check, token({ invite: a.code }))).savingKobo, 10000, "an order that wasn't paid doesn't count");
  await settle(first.reference);
  const NEW = { meterNumber: METER, email: "new@example.com", phone: "08030000002" };
  assert.match((await call(check, token({ ...NEW, invite: a.code }))).inviteProblem, /first purchase/); // the meter
  await pg.query("UPDATE orders SET meter_number = '999999'");
  assert.equal((await call(check, token({ ...NEW, invite: a.code }))).savingKobo, 10000);
  assert.equal((await call(check, token({ ...NEW, phone: "+234 803 000 0001", invite: a.code }))).savingKobo, undefined);
  assert.equal((await call(check, token({ ...NEW, email: "Friend+2@example.com", invite: a.code }))).savingKobo, undefined);
  await pg.query("UPDATE orders SET metadata = jsonb_set(metadata, '{disco,state}', '\"refunded\"')");
  assert.equal((await call(check, token({ invite: a.code }))).savingKobo, 10000, "money that went back wasn't a purchase");
});

test("nobody can invite themselves", async () => {
  const a = await inviter("ada.o@gmail.com");
  const problem = async (more, key) => (await call(check, token({ invite: a.code, ...more }), key)).inviteProblem;
  assert.match(await problem({ email: "adao+1@gmail.com" }), /first purchase/);
  assert.match(await problem({}, a.key), /first purchase/);
  await pg.query("UPDATE accounts SET saved = $1", [JSON.stringify({ places: [{ disco: "abuja-electric", number: METER }] })]);
  assert.match(await problem({}), /first purchase/);
  await pg.query("UPDATE accounts SET saved = '{}'");
  assert.equal(await problem({}), undefined);
});

test("the inviter is rewarded three days after delivery, once, and uses it once", async () => {
  const a = await inviter();
  const ref = await friendBuys(a.code, {}, 2);
  await hourly();
  assert.deepEqual(await call(invites, null, a.key).then(({ ready, waiting }) => [ready, waiting]), [0, 1]);
  await days(ref, 4);
  await hourly(); await Promise.all([hourly(), hourly()]);
  const now = await call(invites, null, a.key);
  assert.deepEqual([now.ready, now.waiting], [1, 0]);
  assert.doesNotMatch(JSON.stringify(now), /friend@|0803/);
  await pg.query("UPDATE orders SET meter_number = '999999'");
  assert.equal((await call(check, mine())).savingKobo, undefined, "only for the phone that is signed in");
  const q = await call(check, mine(), a.key);
  assert.deepEqual([q.savingKobo, q.savingWhy], [10000, "reward"]);
  const { reference } = await call(init, mine({ savingKobo: 10000 }), a.key);
  assert.equal(world.transactions[reference].amount, 500000);
  assert.equal((await call(invites, null, a.key)).ready, 1, "not used until it is paid");
  await settle(reference);
  assert.equal((await call(invites, null, a.key)).ready, 0);
  assert.equal((await call(check, mine(), a.key)).savingKobo, undefined);
  assert.equal((await call(init, mine({ savingKobo: 10000 }), a.key)).status, 409);
});

test("a reward used on something that was never delivered comes back with the money", async () => {
  const a = await rewarded();
  world.vtpass.answer = "refused";
  const { reference } = await call(init, mine({ savingKobo: 10000 }), a.key);
  await settle(reference);
  assert.equal((await call(invites, null, a.key)).ready, 0);
  await pg.query("UPDATE orders SET metadata = jsonb_set(metadata, '{disco,state}', '\"refund-due\"') WHERE reference = $1", [reference]);
  assert.equal(await approveRefund(await orderOf(reference)), "refunding");
  assert.equal(world.refunds[0].amount, 500000, "what they paid, not more");
  assert.equal((await call(invites, null, a.key)).ready, 1);
});

test("one discount can't be spread over many payment pages, also when they are asked for together", async () => {
  const a = await rewarded();
  const tries = await Promise.all(Array.from({ length: 8 }, () => call(init, mine({ savingKobo: 10000 }), a.key)));
  assert.equal(tries.filter((t) => t.status === 201).length, 3);
  assert.equal((await call(check, mine(), a.key)).savingKobo, undefined, "the review step already says so");
  await pg.query("UPDATE saving_pages SET opened_at = now() - interval '25 hours'");
  assert.equal((await call(init, mine({ savingKobo: 10000 }), a.key)).status, 201);
  // Pages can't be saved up over many days either.
  for (let i = 0; i < 8; i++) { await pg.query("DELETE FROM saving_pages"); await call(init, mine({ savingKobo: 10000 }), a.key); }
  assert.equal((await pg.query("SELECT count(*)::int AS n FROM orders WHERE metadata->'saving'->>'why' = 'reward'")).rows[0].n, 10);
  // A friend: the limit follows the meter, whichever email or phone is typed.
  await pg.query("DELETE FROM orders WHERE metadata->'saving'->>'why' = 'reward'");
  const b = await inviter("bola@example.com");
  const opened = [];
  for (let i = 0; i < 5; i++) opened.push((await call(init, token({ invite: b.code, savingKobo: 10000, email: `f${i}@example.com`, phone: `0803000010${i}` }))).status);
  assert.deepEqual(opened, [201, 201, 201, 409, 409]);
  assert.match((await call(check, token({ invite: b.code, email: "f9@example.com", phone: "08030000199" }))).inviteProblem, /several payment pages/);
});

test("a page that couldn't open doesn't use up the discount", async () => {
  const a = await inviter();
  world.paystackDown = true;
  for (let i = 0; i < 4; i++) assert.equal((await call(init, token({ invite: a.code, savingKobo: 10000 }))).status, 502);
  world.paystackDown = false;
  assert.equal((await call(init, token({ invite: a.code, savingKobo: 10000 }))).status, 201);
});

test("airtime bought for a friend doesn't make them the same person", async () => {
  const a = await inviter();
  const air = await call(billInit, { service: "mtn", account: "08030000001", amountNaira: 50, email: "ada@example.com", totalKobo: 5000 });
  await settle(air.reference);
  assert.equal((await call(check, token({ invite: a.code }))).savingKobo, 10000);
  await friendBuys(a.code);
  await hourly();
  assert.equal((await call(invites, null, a.key)).ready, 1);
});

test("no reward when both paid with one card, or it wasn't the friend's first purchase", async () => {
  const a = await inviter();
  const own = await call(init, mine({ meterNumber: METER }));
  await settle(own.reference, "SIG_same");
  await pg.query("UPDATE orders SET meter_number = '888888'");
  assert.doesNotMatch(JSON.stringify((await orderOf(own.reference)).metadata), /SIG_same/, "only a fingerprint is kept");
  await friendBuys(a.code, {}, 4, "SIG_same");
  await hourly();
  assert.equal((await call(invites, null, a.key)).ready, 0);
  assert.equal(await why(), "no-reward:same-person");

  // Two pages opened before either was paid: both are cheaper, one reward.
  await pg.query("DELETE FROM orders"); await pg.query("DELETE FROM saving_pages");
  const pages = [await call(init, token({ invite: a.code, savingKobo: 10000 })), await call(init, token({ invite: a.code, savingKobo: 10000 }))];
  for (const p of pages) { await settle(p.reference); await days(p.reference, 4); }
  await hourly();
  assert.equal((await call(invites, null, a.key)).ready, 1);
});

test("a payment that was sent back or disputed earns nothing, before and after the three days", async () => {
  const a = await inviter();
  const ready = async () => (await call(invites, null, a.key)).ready;
  const again = async () => { await pg.query("DELETE FROM orders"); await pg.query("DELETE FROM saving_pages"); return friendBuys(a.code); };
  let ref = await again();
  world.transactions[ref].status = "reversed";
  await hourly();
  assert.equal(await ready(), 0);
  ref = await again();
  world.refunds.push({ transaction: world.transactions[ref].id, amount: 500000, status: "processed" });
  await hourly();
  assert.equal(await ready(), 0);
  world.refunds = [];
  ref = await again();
  assert.equal((await event("charge.dispute.create", { transaction: { reference: ref } })).status, 200); // before the hourly run has seen it
  await hourly();
  assert.equal(await ready(), 0);
  ref = await again();
  await hourly();
  assert.equal(await ready(), 1);
  await event("refund.pending", { transaction_reference: ref });
  await event("refund.failed", { transaction_reference: ref });
  assert.equal(await ready(), 1);
  await event("refund.processed", { transaction_reference: ref });
  assert.equal(await ready(), 0);
});

test("when Paystack can't be asked, the reward waits", async () => {
  const a = await inviter();
  await friendBuys(a.code);
  world.paystackDown = true;
  await hourly();
  assert.deepEqual(await call(invites, null, a.key).then(({ ready, waiting }) => [ready, waiting]), [0, 1]);
  world.paystackDown = false;
  await hourly();
  assert.equal((await call(invites, null, a.key)).ready, 1);
});

test("twenty rewards in 30 days at most, and test money earns none", async () => {
  const a = await inviter();
  const ref = await friendBuys(a.code);
  await pg.query("UPDATE orders SET metadata = jsonb_set(metadata, '{live}', 'false') WHERE reference = $1", [ref]);
  await hourly();
  assert.deepEqual(await call(invites, null, a.key).then(({ ready, waiting }) => [ready, waiting]), [0, 0]);
  await pg.query("UPDATE orders SET metadata = jsonb_set(metadata, '{live}', 'true') WHERE reference = $1", [ref]);
  const { rows: [{ id }] } = await pg.query("SELECT id FROM accounts");
  for (let i = 0; i < 20; i++) {
    const { rows: [o] } = await pg.query("INSERT INTO orders (reference, amount_kobo) VALUES ($1, 1) RETURNING id", [`OLD-${i}`]);
    await pg.query("INSERT INTO rewards (account_id, order_id, state, ready_at) VALUES ($1, $2, 'ready', now() - interval '29 days')", [id, o.id]);
  }
  await hourly();
  assert.equal((await call(invites, null, a.key)).ready, 20);
  assert.equal(await why(), "no-reward:month-limit");
});

test("deleting the account ends its code and its rewards, and a friend's page that is open still works", async () => {
  const a = await inviter();
  const { reference } = await call(init, token({ invite: a.code, savingKobo: 10000 }));
  await deleteAccount("ada@example.com");
  assert.match((await call(check, token({ invite: a.code }))).inviteProblem, /don't know that code/);
  await settle(reference); await days(reference, 4); await hourly();
  assert.equal((await orderOf(reference)).metadata.disco.state, "delivered");
  assert.equal((await pg.query("SELECT 1 FROM rewards")).rows.length, 0);
  assert.equal((await call(invites, null, a.key)).status, 401);
});
