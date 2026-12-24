import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { pg, world } from "./support/setup.mjs";

// Made-up values, not keys: they only have to look like Paystack's formats.
const TEST_KEY = ["sk", "test", "unit"].join("_");
const LIVE_KEY = ["sk", "live", "unit"].join("_");
const SIGNING = ["whsec", "unit"].join("_");

const load = async (name) => (await import(`../netlify/functions/${name}.mts`)).default;
const [checkout, webhook, verify, shop, init] = await Promise.all(["shop-checkout", "payments-webhook", "payments-verify", "shop", "payments-initialize"].map(load));
const payments = await import("../netlify/lib/payments.mts");

test.beforeEach(() => {
  for (const k of ["PAYSTACK_WEBHOOK_SECRET", "ENA_STRIPE_SECRET_KEY", "CONTEXT"]) delete process.env[k];
  Object.assign(process.env, { PAYSTACK_SECRET_KEY: TEST_KEY, RESEND_API_KEY: "unit" });
  Object.assign(world, { transactions: {}, paystackDown: false, calls: [], emails: [] });
});

const post = (fn, body, ctx = {}) => fn(new Request("https://preview.test/x", { method: "POST", body: JSON.stringify(body) }), { geo: { country: { code: "NG" } }, ...ctx });
const buyer = { name: "Test Buyer", email: "buyer@example.com", phone: "08030000000", address: "1 Test Road", state: "FCT" };
const order = async (ref) => (await pg.query("SELECT * FROM orders WHERE reference = $1", [ref])).rows[0];
const check = async (ref) => (await verify(new Request("https://preview.test/"), { params: { reference: ref } })).json();

async function buy(extra = {}) {
  const res = await post(checkout, { product: "battery-1kwh", quantity: 2, currency: "NGN", ...buyer, ...extra });
  return { status: res.status, ...(await res.json()) };
}
function event(ref, { key = TEST_KEY, signing, t = Math.floor(Date.now() / 1000), type = "charge.success" } = {}) {
  const raw = JSON.stringify({ event: type, data: { reference: ref, amount: 1, currency: "NGN", status: "success" } });
  const headers = signing
    ? { "paystack-signature": `t=${t},v1=old:${"0".repeat(128)},v1=k1:${createHmac("sha512", signing).update(`${t}.${raw}`).digest("hex")}` }
    : { "x-paystack-signature": createHmac("sha512", key).update(raw).digest("hex") };
  return webhook(new Request("https://preview.test/api/payments/webhook", { method: "POST", body: raw, headers }));
}

test("a naira shop order opens Paystack at the catalogue price, with delivery details saved", async () => {
  const r = await buy({ amount: 1, priceNgn: 1 });
  assert.equal(r.status, 201);
  assert.match(r.url, /^https:\/\/checkout\.paystack\.com\//);
  const o = await order(r.reference);
  assert.equal(o.amount_kobo, 2 * 770000 * 100);
  assert.equal(o.provider, "paystack");
  assert.equal(o.metadata.customer.shipping.address.line1, "1 Test Road");
});

test("missing delivery details are refused before any payment page opens", async () => {
  assert.equal((await buy({ address: "" })).status, 400);
  assert.equal((await buy({ email: "nope" })).status, 400);
  assert.equal(world.calls.length, 0);
});

test("dollars still go to Stripe, and are refused when Stripe is off", async () => {
  assert.equal((await buy({ currency: "USD" })).status, 503);
  process.env.ENA_STRIPE_SECRET_KEY = TEST_KEY;
  assert.match((await buy({ currency: "USD" })).url, /stripe/);
});

test("webhook delivered twice plus the return page: one settlement, one receipt, stock taken once", async () => {
  await pg.query("UPDATE stock_items SET quantity = 10 WHERE sku = 'BAT-1KWH'");
  const { reference } = await buy();
  world.transactions[reference].status = "success";
  const statuses = await Promise.all([event(reference), event(reference), check(reference)]);
  assert.equal(statuses[0].status, 200);
  assert.equal((await order(reference)).status, "paid");
  assert.equal(world.emails.length, 1);
  assert.match(world.emails[0].text, /1 Test Road/);
  assert.equal((await pg.query("SELECT quantity FROM stock_items WHERE sku = 'BAT-1KWH'")).rows[0].quantity, 8);
});

test("checking an order while the customer is still paying, or after a declined card, never closes it", async () => {
  const { reference } = await buy();
  assert.equal((await check(reference)).status, "pending");
  world.transactions[reference].status = "failed";
  assert.equal((await check(reference)).status, "failed");
  assert.equal((await order(reference)).status, "pending");
  world.transactions[reference].status = "success";
  await event(reference);
  assert.equal((await check(reference)).status, "paid");
});

test("the amount and currency come from Paystack's API; a mismatch is not settled", async () => {
  for (const wrong of [{ amount: 100 }, { currency: "GHS" }]) {
    const { reference } = await buy();
    Object.assign(world.transactions[reference], { status: "success" }, wrong);
    await event(reference);
    assert.equal((await order(reference)).status, "pending");
  }
});

test("bad signatures are refused", async () => {
  const { reference } = await buy();
  world.transactions[reference].status = "success";
  assert.equal((await event(reference, { key: "wrong" })).status, 401);
  assert.equal((await order(reference)).status, "pending");
});

test("with a signing secret set: current scheme accepted, stale, wrong and old-scheme signatures refused", async () => {
  process.env.PAYSTACK_WEBHOOK_SECRET = SIGNING;
  const { reference } = await buy();
  world.transactions[reference].status = "success";
  const now = Math.floor(Date.now() / 1000);
  assert.equal((await event(reference, { signing: SIGNING, t: now - 301 })).status, 401);
  assert.equal((await event(reference, { signing: "wrong" })).status, 401);
  assert.equal((await event(reference)).status, 401);
  assert.equal((await event(reference, { signing: SIGNING })).status, 200);
  assert.equal((await order(reference)).status, "paid");
});

test("if Paystack can't be reached the webhook asks for a retry, and the retry settles it", async () => {
  const { reference } = await buy();
  world.transactions[reference].status = "success";
  world.paystackDown = true;
  assert.equal((await event(reference)).status, 503);
  world.paystackDown = false;
  assert.equal((await event(reference)).status, 200);
  assert.equal((await order(reference)).status, "paid");
});

test("unknown references are acknowledged and change nothing", async () => {
  assert.equal((await event("SHOP-NOTREAL1")).status, 200);
});

test("a meter top-up paid with Paystack sends a receipt", async () => {
  await pg.query("INSERT INTO meters (meter_number, status) VALUES ('4512889023', 'verified') ON CONFLICT DO NOTHING");
  const res = await post(init, { meterNumber: "4512889023", email: buyer.email, phone: buyer.phone, amountNaira: 5000 });
  const { reference, provider } = await res.json();
  assert.equal(provider, "paystack");
  world.transactions[reference].status = "success";
  await event(reference);
  assert.equal((await order(reference)).status, "paid");
  assert.equal(world.emails.length, 1);
  assert.match(world.emails[0].subject, /top-up receipt/);
});

test("live site: a test key counts as no key, and a live key can't sell units until the meter link is ready", async () => {
  process.env.CONTEXT = "production";
  assert.equal(payments.provider(), "none");
  assert.equal((await buy()).status, 503);
  process.env.PAYSTACK_SECRET_KEY = LIVE_KEY;
  assert.equal(payments.provider(), "paystack");
  assert.equal(payments.topupProvider(), "none");
  const d = await (await shop(new Request("https://x.test/"), {})).json();
  assert.deepEqual([d.providers, d.testMode], [{ NGN: "paystack", USD: null }, false]);
});

test("a live key on a test copy of the site takes no real money", async () => {
  const providers = async () => (await (await shop(new Request("https://preview.test/api/shop"), { geo: {} })).json()).providers;
  Object.assign(process.env, { CONTEXT: "deploy-preview", PAYSTACK_SECRET_KEY: LIVE_KEY, ENA_STRIPE_SECRET_KEY: LIVE_KEY });
  assert.deepEqual(await providers(), { NGN: null, USD: null });
  process.env.CONTEXT = "production";
  assert.deepEqual(await providers(), { NGN: "paystack", USD: "stripe" });
  delete process.env.ENA_STRIPE_SECRET_KEY;
});

test("something that isn't a secret key, such as a Stripe key's ID, never puts a Pay button on the live site", async () => {
  const wrong = ["mk_unit", ["pk", "live", "unit"].join("_"), ["whsec", "unit"].join("_")];
  for (const key of wrong) {
    Object.assign(process.env, { CONTEXT: "production", PAYSTACK_SECRET_KEY: key, ENA_STRIPE_SECRET_KEY: key });
    const d = await (await shop(new Request("https://x.test/api/shop"), { geo: {} })).json();
    assert.deepEqual([d.checkout, d.providers], [false, { NGN: null, USD: null }], key);
    assert.equal((await buy({ currency: "USD" })).status, 503);
  }
  assert.equal(world.calls.length, 0);
});
