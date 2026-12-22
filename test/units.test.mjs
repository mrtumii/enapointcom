import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { pg, world } from "./support/setup.mjs";

// Made-up values, not keys: they only have to look like Paystack's formats.
const TEST_KEY = ["sk", "test", "unit"].join("_");
const LIVE_KEY = ["sk", "live", "unit"].join("_");
const METER = "4512889077";

const load = async (name) => (await import(`../netlify/functions/${name}.mts`)).default;
const [init, webhook] = await Promise.all(["payments-initialize", "payments-webhook"].map(load));
const { retryUnits } = await import("../netlify/lib/payments.mts");
await pg.query("INSERT INTO meters (meter_number, status) VALUES ($1, 'verified')", [METER]);

test.beforeEach(() => {
  for (const k of ["PAYSTACK_WEBHOOK_SECRET", "ENA_STRIPE_SECRET_KEY"]) delete process.env[k];
  Object.assign(process.env, {
    CONTEXT: "production", PAYSTACK_SECRET_KEY: LIVE_KEY, RESEND_API_KEY: "unit",
    ENA_METER_BACKEND_URL: "https://meters.test", ENA_METER_BACKEND_KEY: "unit",
  });
  Object.assign(world, { transactions: {}, paystackDown: false, calls: [], emails: [], credits: {}, metersDown: false, meters: { [METER]: { ready: true } } });
});

async function topUp() {
  const res = await init(new Request("https://preview.test/x", {
    method: "POST", body: JSON.stringify({ meterNumber: METER, email: "buyer@example.com", phone: "08030000000", amountNaira: 5000 }),
  }), { geo: { country: { code: "NG" } } });
  return { status: res.status, ...(await res.json()) };
}
function paid(reference) {
  world.transactions[reference].status = "success";
  const raw = JSON.stringify({ event: "charge.success", data: { reference } });
  const signature = createHmac("sha512", process.env.PAYSTACK_SECRET_KEY).update(raw).digest("hex");
  return webhook(new Request("https://preview.test/x", { method: "POST", body: raw, headers: { "x-paystack-signature": signature } }));
}
const units = async (reference) => (await pg.query(
  "SELECT t.status, t.units_kwh_milli FROM vend_tokens t JOIN orders o ON o.id = t.order_id WHERE o.reference = $1", [reference])).rows[0];
const creditCalls = () => world.calls.filter((c) => c.url.endsWith("/credit")).length;

test("a paid top-up is credited to the meter once, then shows as delivered", async () => {
  const { reference } = await topUp();
  assert.equal(creditCalls(), 0);
  await Promise.all([paid(reference), paid(reference)]);
  const u = await units(reference);
  assert.equal(u.status, "delivered");
  assert.equal(world.credits[reference], u.units_kwh_milli / 1000);
  assert.equal(creditCalls(), 1);
});

test("no payment page opens when the meter isn't ready or the meter service is down", async () => {
  world.meters[METER].ready = false;
  assert.ok((await topUp()).status >= 400);
  world.metersDown = true;
  assert.ok((await topUp()).status >= 400);
  assert.equal(Object.keys(world.transactions).length, 0);
});

test("units paid for while the meter service is down wait, and the retry delivers them", async () => {
  const { reference } = await topUp();
  world.metersDown = true;
  await paid(reference);
  assert.equal((await units(reference)).status, "queued");
  world.metersDown = false;
  await retryUnits();
  assert.equal((await units(reference)).status, "delivered");
  assert.ok(world.credits[reference] > 0);
});

test("a test-key payment never puts units on a real meter", async () => {
  Object.assign(process.env, { CONTEXT: "deploy-preview", PAYSTACK_SECRET_KEY: TEST_KEY });
  const { reference } = await topUp();
  await paid(reference);
  await retryUnits();
  assert.ok(await units(reference));
  assert.equal(creditCalls(), 0);
});
