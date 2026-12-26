import test from "node:test";
import assert from "node:assert/strict";
import { pg, world } from "./support/setup.mjs";

// Complaint 1, "I paid and got no token": the customer paid, closed the page, and the provider's webhook never reached us.

const LIVE_KEY = ["sk", "live", "unit"].join("_"); // made up
const load = async (name) => (await import(`../netlify/functions/${name}.mts`)).default;
const [discoInit, verify, sweep, admin] = await Promise.all(["disco-initialize", "payments-verify", "payments-sweep", "admin-disco"].map(load));
const { sessionCookie } = await import("../netlify/lib/auth.mts");

test.beforeEach(async () => {
  Object.assign(process.env, {
    CONTEXT: "production", PAYSTACK_SECRET_KEY: LIVE_KEY, RESEND_API_KEY: "unit", DISCO_FEE_NAIRA: "100",
    VTPASS_LIVE: "true", VTPASS_API_KEY: "unit", VTPASS_SECRET_KEY: "unit", VTPASS_PUBLIC_KEY: "unit",
  });
  Object.assign(world, { transactions: {}, refunds: [], refundAnswer: "pending", paystackDown: false, calls: [], emails: [], vtpass: { balance: 1e6, sold: {}, answer: "delivered" } });
  await pg.query("DELETE FROM payment_events");
  await pg.query("DELETE FROM orders");
});

const open = async (minutesAgo = 5) => {
  const res = await discoInit(new Request("https://www.enapoint.com/x", { method: "POST", body: JSON.stringify({ disco: "abuja-electric", meterNumber: "1111111111111", amountNaira: 1000, email: "buyer@example.com", phone: "08030000000" }) }));
  const { reference } = await res.json();
  await pg.query("UPDATE orders SET created_at = now() - $2 * interval '1 minute' WHERE reference = $1", [reference, minutesAgo]);
  return reference;
};
const pay = (ref) => { world.transactions[ref].status = "success"; };
const order = async (ref) => (await pg.query("SELECT status, metadata->'disco' AS disco FROM orders WHERE reference = $1", [ref])).rows[0];
const alerts = () => world.emails.filter((e) => e.to[0] === "info@enapoint.com" && /doesn't match/.test(e.subject));
const count = (end) => world.calls.filter((c) => c.url.includes(end)).length;
const later = (ref, minutes) => pg.query("UPDATE orders SET metadata = jsonb_set(metadata, '{askedAt}', to_jsonb(now() - $2 * interval '1 minute')) WHERE reference = $1", [ref, minutes]);

test("paid, page closed, no webhook: the token is still bought and emailed, once", async () => {
  const ref = await open();
  pay(ref);
  await sweep();
  const o = await order(ref);
  assert.deepEqual([o.status, o.disco.state], ["paid", "delivered"]);
  assert.equal(world.emails.filter((e) => e.to[0] === "buyer@example.com" && /token/i.test(e.subject)).length, 1);
  await later(ref, 60);
  await sweep();
  assert.equal(count("/api/pay"), 1);
});

test("the job, the page and a second job at the same moment buy one token", async () => {
  const ref = await open();
  pay(ref);
  await Promise.all([sweep(), sweep(), verify(new Request("https://www.enapoint.com/"), { params: { reference: ref } })]);
  assert.equal(count("/api/pay"), 1);
});

test("an unpaid order stays open, is asked about less and less, and a late payment is still found", async () => {
  const ref = await open(60);
  await sweep();
  await sweep();
  assert.equal(count("/verify/"), 1, "not asked again straight away");
  await later(ref, 5);
  await sweep();
  assert.equal(count("/verify/"), 1, "an hour-old order waits longer than five minutes");
  world.transactions[ref].status = "failed";
  await later(ref, 30);
  await sweep();
  assert.equal((await order(ref)).status, "pending", "a declined card doesn't close it");
  pay(ref);
  await later(ref, 30);
  await sweep();
  assert.equal((await order(ref)).disco.state, "delivered");
});

test("a new order is left to the webhook, and one older than three days is left alone", async () => {
  pay(await open(1));
  pay(await open(4 * 24 * 60));
  await sweep();
  assert.equal(count("/verify/"), 0);
});

test("Paystack silent: nothing is lost, and the next round finds the payment", async () => {
  const ref = await open();
  pay(ref);
  world.paystackDown = true;
  await sweep();
  assert.equal((await order(ref)).status, "pending");
  world.paystackDown = false;
  await later(ref, 5);
  await sweep();
  assert.equal((await order(ref)).disco.state, "delivered");
});

test("a payment of the wrong amount buys nothing, and staff are told once", async () => {
  const ref = await open();
  pay(ref);
  world.transactions[ref].amount -= 100;
  await sweep();
  await later(ref, 30);
  await sweep();
  await verify(new Request("https://www.enapoint.com/"), { params: { reference: ref } });
  assert.deepEqual([(await order(ref)).status, count("/api/pay")], ["pending", 0]);
  assert.equal(alerts().length, 1);
  process.env.ENA_ADMIN_PASSWORD = "unit";
  const page = await (await admin(new Request("https://www.enapoint.com/api/admin/disco", { headers: { cookie: sessionCookie().split(";")[0] } }))).json();
  assert.deepEqual(page.orders.map((o) => [o.reference, o.state]), [[ref, "mismatch"]], "and the staff page shows it");
});

test("if the email about a wrong amount fails, it is sent once email works again", async () => {
  const ref = await open();
  pay(ref);
  world.transactions[ref].amount -= 100;
  delete process.env.RESEND_API_KEY;
  await sweep();
  assert.equal(alerts().length, 0);
  process.env.RESEND_API_KEY = "unit";
  for (let i = 0; i < 2; i++) { await later(ref, 30); await sweep(); }
  assert.equal(alerts().length, 1);
});

test("a payment missed on the last day is still found", async () => {
  const ref = await open(68 * 60);
  pay(ref);
  await later(ref, 4 * 60);
  await sweep();
  assert.equal((await order(ref)).disco.state, "delivered");
});

test("a Stripe shop order whose webhook never came is found as well", async () => {
  process.env.ENA_STRIPE_SECRET_KEY = LIVE_KEY;
  await pg.query(`INSERT INTO orders (reference, email, phone, purpose, amount_kobo, provider, stripe_session_id, authorization_url, created_at, metadata)
    VALUES ('ENA-STRIPE', 'buyer@example.com', '', 'shop', 100000, 'stripe', 'cs_live_x', 'https://checkout.stripe.com/x', now() - interval '5 minutes', '{"charge":{"currency":"USD","amountMinor":5000},"quantity":1}')`);
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url).includes("checkout/sessions/cs_live_x")
    ? Response.json({ id: "cs_live_x", client_reference_id: "ENA-STRIPE", payment_status: "paid", status: "complete", amount_total: 5000, currency: "usd", payment_intent: "pi_1", customer_details: { email: "buyer@example.com" } }) : real(url, init));
  try { await sweep(); } finally { globalThis.fetch = real; delete process.env.ENA_STRIPE_SECRET_KEY; }
  assert.equal((await order("ENA-STRIPE")).status, "paid");
});
