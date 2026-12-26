import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { pg, world } from "./support/setup.mjs";

// The owner's rule, 2026-12-24: money for something that wasn't delivered goes back to the customer.
// It moves only once VTpass confirms that nothing was sold and the owner approves it, and never twice.

const LIVE_KEY = ["sk", "live", "unit"].join("_"); // made up
const load = async (name) => (await import(`../netlify/functions/${name}.mts`)).default;
const [discoInit, billInit, webhook, verify, admin] = await Promise.all(["disco-initialize", "bills-initialize", "payments-webhook", "payments-verify", "admin-disco"].map(load));
const { supplyWaiting } = await import("../netlify/lib/disco.mts");
const { sessionCookie } = await import("../netlify/lib/auth.mts");

test.beforeEach(async () => {
  delete process.env.PAYSTACK_WEBHOOK_SECRET;
  Object.assign(process.env, {
    CONTEXT: "production", PAYSTACK_SECRET_KEY: LIVE_KEY, RESEND_API_KEY: "unit", DISCO_FEE_NAIRA: "100", BILLS_FEES: "airtime=0", ENA_ADMIN_PASSWORD: "unit",
    VTPASS_LIVE: "true", VTPASS_API_KEY: "unit", VTPASS_SECRET_KEY: "unit", VTPASS_PUBLIC_KEY: "unit",
  });
  Object.assign(world, { transactions: {}, refunds: [], refundAnswer: "pending", paystackDown: false, calls: [], emails: [], vtpass: { balance: 1e6, sold: {}, answer: "refused" } });
  await pg.query("DELETE FROM orders WHERE purpose IN ('disco-token', 'bill')");
});

const post = async (fn, body) => (await fn(new Request("https://www.enapoint.com/x", { method: "POST", body: JSON.stringify(body) }), { geo: { country: { code: "NG" } } })).json();
const event = (name, data) => {
  const raw = JSON.stringify({ event: name, data });
  return webhook(new Request("https://www.enapoint.com/x", { method: "POST", body: raw, headers: { "x-paystack-signature": createHmac("sha512", LIVE_KEY).update(raw).digest("hex") } }));
};
const pay = (reference) => { world.transactions[reference].status = "success"; return event("charge.success", { reference }); };
const token = async () => {
  const { reference } = await post(discoInit, { disco: "abuja-electric", type: "prepaid", meterNumber: "1111111111111", amountNaira: 5000, email: "buyer@example.com", phone: "08030000000" });
  await pay(reference);
  return reference;
};
const state = async (ref) => { const r = await (await verify(new Request("https://www.enapoint.com/"), { params: { reference: ref } })).json(); return (r.disco ?? r.bill).state; };
/** Lets `minutes` pass for an order, then does what the two-minute job does. */
const later = async (ref, minutes) => {
  const at = new Date(Date.now() - minutes * 60000).toISOString();
  await pg.query(`UPDATE orders SET metadata = jsonb_set(jsonb_set(metadata, '{disco,checkedAt}', to_jsonb($2::text)), '{disco,startedAt}', to_jsonb($2::text)) WHERE reference = $1`, [ref, at]);
  await supplyWaiting();
};
const approve = async (ref, signedIn = true) => (await admin(new Request("https://www.enapoint.com/api/admin/disco", { method: "POST", body: JSON.stringify({ reference: ref, action: "approve-refund" }), headers: signedIn ? { cookie: sessionCookie().split(";")[0] } : {} }))).json();
const giveUp = async (ref) => { for (let i = 0; i < 4; i++) await later(ref, 20); };
const bought = () => world.calls.filter((c) => c.url.endsWith("/api/pay")).length;
const asked = () => world.calls.filter((c) => c.url.endsWith("/refund")).map((c) => JSON.parse(c.body));
const mail = (to, about) => world.emails.filter((e) => e.to[0] === to && about.test(e.subject)).length;
const staff = async (reference) => (await admin(new Request("https://www.enapoint.com/api/admin/disco", { method: reference ? "POST" : "GET", body: reference && JSON.stringify({ reference }), headers: { cookie: sessionCookie().split(";")[0] } }))).json();

test("a token that can't be bought: the whole payment, fee included, goes back once and is never bought again", async () => {
  const ref = await token();
  assert.equal(await state(ref), "queued");
  assert.equal(asked().length, 0, "the first refusal is tried again, not refunded");
  await giveUp(ref);
  await later(ref, 600);
  assert.equal(await state(ref), "refund-due");
  assert.deepEqual([asked().length, mail("info@enapoint.com", /Approve a refund/), mail("buyer@example.com", /couldn't deliver/), mail("buyer@example.com", /money is coming back/)], [0, 1, 1, 0], "nothing moves without approval");
  await approve(ref, false);
  assert.equal(await state(ref), "refund-due", "approving needs a sign-in");
  assert.equal((await staff()).orders[0].state, "refund-due");
  await Promise.all([approve(ref), approve(ref)]);
  assert.equal(await state(ref), "refunding");
  assert.deepEqual(asked().map((r) => [r.amount, r.reference, r.transaction]), [[515000, `${ref}-BACK`, "1000"]]);
  assert.equal(mail("buyer@example.com", /money is coming back/), 1);
  world.vtpass.answer = "delivered";
  const before = bought();
  await Promise.all([later(ref, 40), later(ref, 40), staff(ref), approve(ref), pay(ref)]);
  world.refunds[0].status = "processed";
  await Promise.all([event("refund.processed", { transaction_reference: ref }), event("refund.processed", { transaction_reference: ref })]);
  assert.equal(await state(ref), "refunded");
  await later(ref, 90);
  assert.deepEqual([bought(), asked().length, mail("buyer@example.com", /money is coming back/)], [before, 1, 1]);
});

test("a bill is refunded the same way", async () => {
  const { reference } = await post(billInit, { service: "mtn", account: "08031112222", amountNaira: 500, totalKobo: 50000, email: "buyer@example.com", phone: "08030000000" });
  world.vtpass.requery = "016";
  // The pretend VTpass sells airtime unless it is told to refuse.
  await pay(reference);
  await giveUp(reference);
  await approve(reference);
  assert.equal(await state(reference), "refunding");
  assert.equal(world.refunds[0].amount, 50000);
});

test("no refund while nobody knows whether it was sold, and one as soon as VTpass says it failed", async () => {
  Object.assign(world.vtpass, { answer: "timeout", requery: "099" });
  const ref = await token();
  await later(ref, 5);
  await later(ref, 70);
  assert.equal(await state(ref), "stuck");
  await later(ref, 600);
  assert.equal((await staff(ref)).ok, false);
  assert.equal(asked().length, 0);
  assert.equal((await approve(ref)).ok, false, "an unclear order can't be approved");
  assert.equal(asked().length, 0);
  world.vtpass.requery = "016";
  await later(ref, 600);
  assert.equal(await state(ref), "refund-due");
  await approve(ref);
  assert.deepEqual([bought(), asked().length], [1, 1]);
});

test("a late token still arrives instead of a refund", async () => {
  Object.assign(world.vtpass, { answer: "timeout", requery: "099" });
  const ref = await token();
  await later(ref, 70);
  delete world.vtpass.requery;
  await later(ref, 600);
  assert.equal(await state(ref), "delivered");
  assert.equal(asked().length, 0);
});

test("an answer about our key or address, not about the purchase, neither buys again nor refunds", async () => {
  Object.assign(world.vtpass, { answer: "timeout", requery: "087" });
  const ref = await token();
  await later(ref, 20);
  assert.equal(await state(ref), "buying");
  await later(ref, 70);
  await later(ref, 600);
  assert.equal(await state(ref), "stuck");
  assert.deepEqual([bought(), asked().length], [1, 0]);
});

test("VTpass refuses, then says it sold it after all: the customer gets the token, not the money", async () => {
  const ref = await token();
  for (let i = 0; i < 3; i++) await later(ref, 20);
  const real = world.vtpass.sold;
  // The fifth purchase answers "refused" but is on VTpass's books.
  world.vtpass.sold = new Proxy(real, { get: () => ({ serviceID: "abuja-electric" }) });
  await later(ref, 20);
  assert.equal(await state(ref), "delivered");
  assert.equal(asked().length, 0);
});

test("a refund whose answer is lost is looked up, not sent again", async () => {
  world.refundAnswer = "lost";
  const ref = await token();
  await giveUp(ref);
  await approve(ref);
  assert.equal(mail("buyer@example.com", /money is coming back/), 0, "not promised before Paystack has it");
  world.refundAnswer = "pending";
  await later(ref, 10);
  assert.deepEqual([asked().length, world.refunds.length, mail("buyer@example.com", /money is coming back/)], [1, 1, 1]);
});

test("Paystack's balance is too low: staff hear once, and the refund goes out when there is money", async () => {
  world.refundAnswer = "low balance";
  const ref = await token();
  await giveUp(ref);
  await approve(ref);
  await later(ref, 70);
  await later(ref, 70);
  assert.equal(mail("info@enapoint.com", /Refund needs a person/), 1);
  assert.equal((await staff()).orders[0].state, "refund-help");
  world.refundAnswer = "pending";
  await later(ref, 70);
  assert.deepEqual([await state(ref), world.refunds.length, mail("buyer@example.com", /money is coming back/)], ["refunding", 1, 1]);
});

test("a refund that Paystack can't finish goes to staff and isn't repeated by itself", async () => {
  const ref = await token();
  await giveUp(ref);
  await approve(ref);
  world.refunds[0].status = "failed";
  await event("refund.failed", { transaction_reference: ref });
  await later(ref, 90);
  assert.equal(mail("info@enapoint.com", /Refund needs a person/), 1);
  assert.equal(world.refunds.length, 1);
  // Staff send it again in Paystack.
  world.refunds.push({ id: 2, transaction: 1000, amount: 515000, status: "processed" });
  await event("refund.processed", { transaction_reference: ref });
  assert.equal(await state(ref), "refunded");
});

test("money staff send back in Paystack stops the purchase, and an unread refund is asked about again", async () => {
  const ref = await token();
  world.refunds.push({ id: 9, transaction: 1000, amount: 515000, status: "processed" });
  world.paystackDown = true;
  assert.equal((await event("refund.processed", { transaction_reference: ref })).status, 503);
  world.paystackDown = false;
  assert.equal((await event("refund.processed", { transaction_reference: ref })).status, 200);
  world.vtpass.answer = "delivered";
  const before = bought();
  await later(ref, 90);
  assert.deepEqual([await state(ref), bought(), asked().length], ["refunded", before, 0]);
});

test("a refund notice without Paystack's signature, or with no refund behind it, changes nothing", async () => {
  const ref = await token();
  const res = await webhook(new Request("https://www.enapoint.com/x", { method: "POST", body: JSON.stringify({ event: "refund.processed", data: { transaction_reference: ref } }) }));
  assert.equal(res.status, 401);
  await event("refund.processed", { transaction_reference: ref });
  assert.equal(await state(ref), "queued");
});

test("a token found while the refund waited is delivered, and approving sends no money", async () => {
  const ref = await token();
  await giveUp(ref);
  world.vtpass.sold = new Proxy({}, { get: () => ({ serviceID: "abuja-electric" }) });
  await approve(ref);
  assert.equal(await state(ref), "delivered");
  assert.equal(asked().length, 0);
});

test("a refund the owner makes in Paystack also closes one that waits for approval", async () => {
  const ref = await token();
  await giveUp(ref);
  world.refunds.push({ id: 9, transaction: 1000, amount: 515000, status: "processed" });
  await event("refund.processed", { transaction_reference: ref });
  await approve(ref);
  assert.deepEqual([await state(ref), asked().length], ["refunded", 0]);
});
