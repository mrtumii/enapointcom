// Airtime, data, TV, internet and exam PINs: complaint 1 (paid and got nothing) for everything beside electricity.
import test from "node:test";
import assert from "node:assert/strict";
import { pg, world } from "./support/setup.mjs";

const LIVE_KEY = ["sk", "live", "unit"].join("_"), TEST_KEY = ["sk", "test", "unit"].join("_"); // made up, only shaped like keys
const load = async (name) => (await import(`../netlify/functions/${name}.mts`)).default;
const [plans, check, init, verify, shop, help] = await Promise.all(["bills-plans", "bills-check", "bills-initialize", "payments-verify", "shop", "help"].map(load));
const { supplyWaiting } = await import("../netlify/lib/disco.mts");
const { forgetPlans, nigerianPhone } = await import("../netlify/lib/bills.mts");

test.beforeEach(async () => {
  Object.assign(process.env, {
    CONTEXT: "production", PAYSTACK_SECRET_KEY: LIVE_KEY, RESEND_API_KEY: "unit", DISCO_FEE_NAIRA: "", BILLS_FEES: "airtime=0, data=10, tv=100, internet=0, exam=50",
    VTPASS_LIVE: "true", VTPASS_API_KEY: "unit", VTPASS_SECRET_KEY: "unit", VTPASS_PUBLIC_KEY: "unit",
  });
  Object.assign(world, { transactions: {}, calls: [], emails: [], vtpass: { balance: 1e6, sold: {}, answer: "delivered" } });
  forgetPlans();
  await pg.query("DELETE FROM orders WHERE purpose = 'bill'");
});

const geo = { geo: { country: { code: "NG" } } };
const post = async (fn, body) => {
  const res = await fn(new Request("https://preview.test/x", { method: "POST", body: JSON.stringify(body) }), geo);
  return { status: res.status, ...(await res.json()) };
};
const list = async (service) => { const res = await plans(new Request(`https://preview.test/api/bills/plans?service=${service}`)); return { status: res.status, ...(await res.json()) }; };
const me = { email: "buyer@example.com", phone: "08030000000" };
/** Looks at the price, then pays it, like the app does. */
const order = async (body) => { const q = await post(check, body); return { q, ...(await post(init, { ...me, ...body, totalKobo: q.totalKobo })) }; };
const receipt = async (ref) => (await verify(new Request("https://preview.test/"), { params: { reference: ref } })).json();
const pay = (ref) => { world.transactions[ref].status = "success"; return receipt(ref); };
const sent = () => world.calls.filter((c) => c.url.endsWith("/api/pay")).map((c) => { const { request_id, ...rest } = JSON.parse(c.body); assert.match(request_id, /^\d{12}/); return rest; });
const age = (ref, minutes) => pg.query(`UPDATE orders SET metadata = jsonb_set(jsonb_set(metadata, '{disco,checkedAt}', to_jsonb($2::text)), '{disco,startedAt}', to_jsonb($2::text)) WHERE reference = $1`, [ref, new Date(Date.now() - minutes * 60000).toISOString()]);
const onSale = async () => (await (await shop(new Request("https://preview.test/api/shop"), geo)).json()).bills;

test("airtime reaches the phone it was bought for, once, however often we hear about the payment", async () => {
  const { reference, q } = await order({ service: "mtn", account: "+234 803 111 2222", amountNaira: 500 });
  assert.equal(q.totalKobo, 50000);
  assert.equal(sent().length, 0, "nothing is bought before the payment");
  await Promise.all([pay(reference), pay(reference)]);
  const r = await receipt(reference);
  assert.equal(r.bill.state, "delivered");
  assert.equal(r.disco, undefined);
  assert.deepEqual(sent(), [{ serviceID: "mtn", amount: 500, phone: "08031112222" }]);
  assert.ok(world.emails.some((e) => /airtime has been sent/.test(e.subject)));
});

test("data: cheapest plan first, the server's price is charged, and the plan's code is what we buy", async () => {
  const all = (await list("mtn-data")).plans;
  assert.deepEqual(all.map((p) => p.kobo), [10000, 20000, 60000, 100000, 100000, 150000, 350000, 750000, 10000000]);
  const { reference, q } = await order({ service: "mtn-data", account: "08031112222", plan: "mtn-1gb-600", amountNaira: 1 });
  assert.equal(q.totalKobo, 61000);
  await pay(reference);
  assert.equal(world.transactions[reference].amount, 61000);
  assert.deepEqual(sent(), [{ serviceID: "mtn-data", amount: 600, phone: "08031112222", billersCode: "08031112222", variation_code: "mtn-1gb-600" }]);
});

test("a plan code that VTpass lists at two prices isn't sold, and odd kobo are kept", async () => {
  assert.deepEqual((await list("glo-data")).plans.map((p) => p.code), ["glo100"]);
  assert.equal((await list("airtel-data")).plans[0].kobo, 4999);
  assert.equal((await order({ service: "glo-data", account: "08051112222", plan: "glo-mega-75000" })).status, 409);
});

test("a decoder can be renewed at its own price or moved to another package", async () => {
  const found = await post(check, { service: "dstv", account: "1212121212", find: true });
  assert.equal(found.holder, "AD••• OK•••");
  assert.deepEqual(found.renewal, { name: "DStv Yanga", kobo: 600000 });
  await pay((await order({ service: "dstv", account: "1212121212", renew: true })).reference);
  await pay((await order({ service: "dstv", account: "1212121212", plan: "dstv-confam" })).reference);
  assert.deepEqual(sent(), [
    { serviceID: "dstv", amount: 6000, phone: "08030000000", billersCode: "1212121212", subscription_type: "renew" },
    { serviceID: "dstv", amount: 11000, phone: "08030000000", billersCode: "1212121212", variation_code: "dstv-confam", subscription_type: "change" },
  ]);
  assert.equal((await post(check, { service: "gotv", account: "9999999999", find: true })).status, 404);
  assert.equal((await post(check, { service: "gotv", account: "1212121212", renew: true })).status, 409, "no renewal price, no renewal");
});

test("a price that changed after the review step is shown again, not charged", async () => {
  const q = await post(check, { service: "dstv", account: "1212121212", renew: true });
  world.vtpass.renewal = 7000;
  const r = await post(init, { ...me, service: "dstv", account: "1212121212", renew: true, totalKobo: q.totalKobo });
  assert.equal(r.status, 409);
  assert.equal(Object.keys(world.transactions).length, 0);
  assert.equal((await post(init, { ...me, service: "mtn", account: "08031112222", amountNaira: 500 })).status, 409, "a total must be sent");
});

test("PINs are shown on the receipt and emailed: WAEC, JAMB and Spectranet", async () => {
  for (const [body, pin, serial] of [
    [{ service: "waec", plan: "waecdirect" }, "098765432112", "WRN123456790"],
    [{ service: "jamb", account: "0123456789", plan: "utme-no-mock" }, "3678251321392432", ""],
    [{ service: "spectranet", account: "08031112222", plan: "vt-1000" }, "08318586", "2024122310002159"],
  ]) {
    const { reference } = await order(body);
    const r = await pay(reference);
    assert.equal(r.bill.state, "delivered", body.service);
    assert.deepEqual([r.bill.pins[0].pin, r.bill.pins[0].serial], [pin, serial]);
    assert.ok(world.emails.some((e) => e.text.includes(pin)));
  }
  assert.equal((await order({ service: "jamb", account: "9999999999", plan: "utme-mock" })).status, 404);
});

test("a PIN purchase without its PIN isn't called delivered; we ask again and never buy twice", async () => {
  world.vtpass.noPin = true;
  const { reference } = await order({ service: "waec", plan: "waecdirect" });
  assert.equal((await pay(reference)).bill.state, "buying");
  world.vtpass.noPin = false;
  await age(reference, 5);
  await supplyWaiting();
  assert.equal((await receipt(reference)).bill.pins[0].pin, "098765432112");
  assert.equal(sent().length, 1);
});

test("a lost or pending answer is asked about, and airtime is never sent twice", async () => {
  Object.assign(world.vtpass, { answer: "timeout", pending: true });
  const { reference } = await order({ service: "mtn", account: "08031112222", amountNaira: 500 });
  assert.equal((await pay(reference)).bill.state, "buying");
  assert.ok(world.emails.some((e) => /hasn't confirmed it yet/.test(e.text)));
  await age(reference, 5);
  await supplyWaiting();
  assert.equal((await receipt(reference)).bill.state, "buying", "pending isn't delivered");
  world.vtpass.pending = false;
  await age(reference, 5);
  await supplyWaiting();
  assert.equal((await receipt(reference)).bill.state, "delivered");
  assert.equal(sent().length, 1);
});

test("Smile: the account is found from its email", async () => {
  const { reference, q } = await order({ service: "smile-direct", account: "ada@smile.test", plan: "516" });
  assert.equal(q.holder, "AD••• OK•••");
  await pay(reference);
  assert.equal(sent()[0].billersCode, "1402000001");
  assert.equal((await order({ service: "smile-direct", account: "no@smile.test", plan: "516" })).status, 404);
});

test("wrong numbers and amounts are refused before any payment page opens", async () => {
  for (const body of [{ service: "mtn", account: "12345", amountNaira: 500 }, { service: "mtn", account: "08031112222", amountNaira: 49 }, { service: "mtn", account: "08031112222", amountNaira: 50001 },
    { service: "mtn", account: "08031112222", amountNaira: 99.5 }, { service: "dstv", account: "12", find: true }, { service: "mtn-data", account: "", plan: "mtn-1gb-600" }]) {
    assert.equal((await post(check, body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await post(init, { service: "mtn", account: "08031112222", amountNaira: 500, email: "x", totalKobo: 50000 })).status, 400);
  assert.equal((await post(init, { service: "waec", plan: "waecdirect", email: me.email, phone: "", totalKobo: 95000 })).status, 400);
  world.vtpass.balance = 499;
  assert.equal((await order({ service: "mtn", account: "08031112222", amountNaira: 500 })).status, 409);
  assert.equal(Object.keys(world.transactions).length, 0);
  assert.deepEqual(["0803 111 2222", "+2348031112222", "8031112222", "0203 111 2222"].map(nigerianPhone), ["08031112222", "08031112222", "08031112222", ""]);
});

test("only the kinds the owner set a fee for are on sale, and never with test and real money mixed", async () => {
  assert.deepEqual((await onSale()).kinds.map((k) => [k.kind, k.feeKobo]), [["airtime", 0], ["data", 1000], ["tv", 10000], ["internet", 0], ["exam", 5000]]);
  process.env.BILLS_FEES = "airtime=0, tv=lots, bank=5";
  assert.deepEqual((await onSale()).kinds.map((k) => k.kind), ["airtime"]);
  assert.equal((await post(check, { service: "dstv", account: "1212121212", find: true })).status, 503);
  assert.equal((await list("mtn-data")).status, 503);
  process.env.BILLS_FEES = "";
  assert.equal(await onSale(), null);
  Object.assign(process.env, { BILLS_FEES: "airtime=0", CONTEXT: "deploy-preview", PAYSTACK_SECRET_KEY: TEST_KEY });
  assert.equal(await onSale(), null);
  assert.equal((await post(check, { service: "mtn", account: "08031112222", amountNaira: 500 })).status, 503);
});

test("someone who paid still gets it after the owner takes that kind off sale", async () => {
  world.vtpass.answer = "refused";
  const { reference } = await order({ service: "mtn", account: "08031112222", amountNaira: 500 });
  await pay(reference);
  Object.assign(world.vtpass, { answer: "delivered" });
  process.env.BILLS_FEES = "";
  await age(reference, 5);
  await supplyWaiting();
  assert.equal((await receipt(reference)).bill.state, "delivered");
});

test("airtime then data for one number: VTpass's duplicate refusal is tried again, without a word to staff", async () => {
  world.vtpass.answer = "duplicate";
  const { reference } = await order({ service: "mtn-data", account: "08031112222", plan: "mtn-1gb-600" });
  await pay(reference);
  world.vtpass.answer = "delivered";
  const before = sent().length;
  await supplyWaiting(); // too soon
  assert.equal(sent().length, before);
  await age(reference, 5);
  await supplyWaiting();
  assert.equal((await receipt(reference)).bill.state, "delivered");
  assert.ok(!world.emails.some((e) => /refused/i.test(e.subject)));
});

test("help on a bill tells staff what it was", async () => {
  const { reference } = await order({ service: "dstv", account: "1212121212", renew: true });
  assert.match((await post(help, { reference, message: "Still no picture" })).caseNumber, /^HELP-/);
  assert.ok(world.emails.some((e) => /DStv/.test(e.text)));
});
