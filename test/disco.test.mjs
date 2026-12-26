import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { pg, world } from "./support/setup.mjs";

// Made-up values, not keys: they only have to look like the providers' formats.
const TEST_KEY = ["sk", "test", "unit"].join("_");
const LIVE_KEY = ["sk", "live", "unit"].join("_");
const METER = "1111111111111";

const load = async (name) => (await import(`../netlify/functions/${name}.mts`)).default;
const [check, init, webhook, verify, shop] = await Promise.all(["meter-check", "disco-initialize", "payments-webhook", "payments-verify", "shop"].map(load));
const { supplyWaiting } = await import("../netlify/lib/disco.mts");
await pg.query("INSERT INTO meters (meter_number, status, holder_name) VALUES ('4512889088', 'verified', 'Musa Bello')");

test.beforeEach(async () => {
  for (const k of ["PAYSTACK_WEBHOOK_SECRET", "ENA_STRIPE_SECRET_KEY", "ENA_METER_BACKEND_URL", "ENA_METER_BACKEND_KEY"]) delete process.env[k];
  Object.assign(process.env, {
    CONTEXT: "production", PAYSTACK_SECRET_KEY: LIVE_KEY, RESEND_API_KEY: "unit", DISCO_FEE_NAIRA: "100", BILLS_FEES: "airtime=0",
    VTPASS_LIVE: "true", VTPASS_API_KEY: "unit", VTPASS_SECRET_KEY: "unit", VTPASS_PUBLIC_KEY: "unit",
  });
  Object.assign(world, { transactions: {}, refunds: [], refundAnswer: "pending", paystackDown: false, calls: [], emails: [], vtpass: { balance: 1e6, sold: {}, answer: "delivered" } });
  await pg.query("DELETE FROM orders WHERE purpose = 'disco-token'");
});

const geo = { geo: { country: { code: "NG" } } };
const post = async (fn, body) => {
  const res = await fn(new Request("https://preview.test/x", { method: "POST", body: JSON.stringify(body) }), geo);
  return { status: res.status, ...(await res.json()) };
};
const purchase = { disco: "abuja-electric", type: "prepaid", meterNumber: METER, amountNaira: 5000, email: "buyer@example.com", phone: "08030000000" };
const pay = async (reference) => {
  world.transactions[reference].status = "success";
  const raw = JSON.stringify({ event: "charge.success", data: { reference } });
  return webhook(new Request("https://preview.test/x", { method: "POST", body: raw, headers: { "x-paystack-signature": createHmac("sha512", process.env.PAYSTACK_SECRET_KEY).update(raw).digest("hex") } }));
};
const receipt = async (ref) => (await verify(new Request("https://preview.test/"), { params: { reference: ref } })).json();
const sold = () => world.calls.filter((c) => c.url.endsWith("/api/pay")).length;
/** Makes the last supply step look `minutes` old. */
const age = (ref, minutes) => pg.query(`UPDATE orders SET metadata = jsonb_set(jsonb_set(metadata, '{disco,checkedAt}', to_jsonb($2::text)), '{disco,startedAt}', to_jsonb($2::text)) WHERE reference = $1`, [ref, new Date(Date.now() - minutes * 60000).toISOString()]);
const discos = async () => (await (await shop(new Request("https://preview.test/api/shop"), geo)).json()).discos;

test("the review step shows part of the name, the fee and the total, and never the address", async () => {
  const r = await post(check, purchase);
  assert.equal(r.holder, "AD••• OK•••");
  assert.equal(r.serviceChargeKobo, 15000);
  assert.equal(r.totalKobo, 515000);
  assert.doesNotMatch(JSON.stringify(r), /OKAFOR|Secret/);
  assert.equal((await post(check, { ...purchase, meterNumber: "2222222222222" })).status, 404);
});

// The owner's amounts, 2026-12-26: [token, fee], at both edges of every band.
const FEES = [[1000, 100], [2000, 100], [2001, 150], [5000, 150], [5001, 200], [10000, 200], [10001, 250], [20000, 250], [20001, 450], [50000, 450], [50001, 750], [100000, 750], [100001, 1000], [200000, 1000]];

test("the fee grows with the token, and the review, the payment and the order all agree", async () => {
  const bands = (await discos()).fees;
  for (const [amountNaira, fee] of FEES) {
    const total = (amountNaira + fee) * 100;
    const review = await post(check, { ...purchase, amountNaira });
    assert.deepEqual([review.serviceChargeKobo, review.totalKobo], [fee * 100, total], `review, ₦${amountNaira}`);
    assert.equal(bands.find((b) => amountNaira <= b.upToNaira).feeKobo, fee * 100, `page, ₦${amountNaira}`);
    const { reference } = await post(init, { ...purchase, amountNaira, feeKobo: 0, serviceChargeKobo: 0, totalKobo: total });
    assert.equal(world.transactions[reference].amount, total, `Paystack, ₦${amountNaira}`);
    const { rows: [o] } = await pg.query("SELECT amount_kobo, service_charge_kobo FROM orders WHERE reference = $1", [reference]);
    assert.deepEqual([Number(o.amount_kobo), Number(o.service_charge_kobo)], [total, fee * 100], `order, ₦${amountNaira}`);
  }
  assert.equal((await post(check, { ...purchase, amountNaira: 200001 })).status, 400);
});

test("a phone number the company would refuse is caught before payment; one from abroad is fine", async () => {
  for (const phone of ["", "++++++++++++", "12345", "0".repeat(30)]) assert.equal((await post(init, { ...purchase, phone })).status, 400, phone);
  for (const phone of ["+234 803 000 0000", "+44 7700 900123"]) assert.equal((await post(init, { ...purchase, phone })).status, 201, phone);
});

test("a price that changed after the review step opens no payment page", async () => {
  const { totalKobo } = await post(check, purchase);
  process.env.DISCO_FEE_NAIRA = "200";
  assert.equal((await post(init, { ...purchase, totalKobo })).status, 409);
  assert.deepEqual(Object.keys(world.transactions), []);
  // A page from before this check doesn't send the total. It is charged the server's price.
  const { reference } = await post(init, purchase);
  assert.equal(world.transactions[reference].amount, 525000);
});

test("no token loses ENA money at VTpass's published commissions", async () => {
  // https://www.vtpass.com/commissions, API column, 2026-12-26: percent, and the most VTpass pays on one token.
  const COMMISSION = { aba: [1.7], abuja: [1.2, 1300], benin: [1.5], enugu: [1.4], eko: [1], ibadan: [1.1], ikeja: [1, 1500], jos: [0.9], kaduna: [1.5], kano: [1], portharcourt: [1.1], yola: [1.2] };
  const { discoFeeFor } = await import("../netlify/lib/disco.mts");
  for (let naira = 1000; naira <= 200000; naira += 50) {
    const paid = naira + discoFeeFor(naira);
    const paystack = Math.min(paid * 0.015 + (paid >= 2500 ? 100 : 0), 2000);
    for (const [name, [percent, most = Infinity]] of Object.entries(COMMISSION)) {
      assert.ok(discoFeeFor(naira) + Math.min((naira * percent) / 100, most) > paystack, `${name}, ₦${naira}`);
    }
  }
});

test("an ENA meter is reviewed the same way", async () => {
  Object.assign(process.env, { CONTEXT: "deploy-preview", PAYSTACK_SECRET_KEY: TEST_KEY });
  const r = await post(check, { meterNumber: "4512889088", amountNaira: 5000 });
  assert.equal(r.holder, "Mu••• Be•••");
  assert.equal(r.totalKobo, 500000);
  assert.ok(r.unitsKwhMilli > 0);
});

test("a paid order buys one token, however many times we hear about the payment", async () => {
  const { reference } = await post(init, purchase);
  assert.equal(sold(), 0);
  await Promise.all([pay(reference), pay(reference), receipt(reference)]);
  const r = await receipt(reference);
  assert.equal(r.disco.token, "2636-2054-4059-8275-7802");
  assert.equal(r.disco.units, "13.3");
  assert.equal(sold(), 1);
  assert.equal(Object.values(world.vtpass.sold)[0].amount, 5000);
  assert.ok(world.emails.some((e) => e.text.includes("2636-2054-4059-8275-7802")));
});

test("when the supplier's answer is lost we ask about the purchase and never buy again", async () => {
  world.vtpass.answer = "timeout";
  const { reference } = await post(init, purchase);
  await pay(reference);
  assert.equal((await receipt(reference)).disco.state, "buying");
  await age(reference, 5);
  await supplyWaiting();
  assert.equal((await receipt(reference)).disco.token, "2636-2054-4059-8275-7802");
  assert.equal(sold(), 1);
});

test("a refused purchase is told to staff, tried again later and then delivered", async () => {
  world.vtpass.answer = "refused";
  const { reference } = await post(init, purchase);
  await pay(reference);
  assert.equal((await receipt(reference)).disco.state, "queued");
  assert.ok(world.emails.some((e) => e.to[0] === "info@enapoint.com" && /018/.test(e.text)));
  world.vtpass.answer = "delivered";
  await supplyWaiting();
  assert.equal(sold(), 1, "waits before trying again");
  await age(reference, 5);
  await supplyWaiting();
  assert.equal((await receipt(reference)).disco.state, "delivered");
});

test("no payment page opens when our supplier wallet can't cover the token", async () => {
  world.vtpass.balance = 4999;
  assert.equal((await post(check, purchase)).status, 503);
  assert.equal((await post(init, purchase)).status, 409);
  assert.equal(Object.keys(world.transactions).length, 0);
});

test("Disco sales stay off without a fee, without a supplier, and when test and real money would mix", async () => {
  assert.equal((await discos()).list.length, 10);
  for (const change of [{ DISCO_FEE_NAIRA: "" }, { VTPASS_API_KEY: "" }, { VTPASS_LIVE: "" }, { CONTEXT: "deploy-preview", PAYSTACK_SECRET_KEY: TEST_KEY }]) {
    const before = Object.fromEntries(Object.keys(change).map((k) => [k, process.env[k]]));
    Object.assign(process.env, change);
    assert.equal(await discos(), null, JSON.stringify(Object.keys(change)));
    assert.equal((await post(init, purchase)).status, 503);
    Object.assign(process.env, before);
  }
});

test("an order paid with test money never gets a real token", async () => {
  Object.assign(process.env, { CONTEXT: "deploy-preview", PAYSTACK_SECRET_KEY: TEST_KEY, VTPASS_LIVE: "" });
  world.vtpass.answer = "refused";
  const { reference } = await post(init, purchase);
  await pay(reference);
  await age(reference, 30);
  Object.assign(process.env, { PAYSTACK_SECRET_KEY: LIVE_KEY, VTPASS_LIVE: "true", CONTEXT: "production" });
  await supplyWaiting();
  assert.equal(world.calls.filter((c) => c.url === "https://vtpass.com/api/pay").length, 0);
});

const { sessionCookie } = await import("../netlify/lib/auth.mts");
const admin = (await import("../netlify/functions/admin-disco.mts")).default;
const staff = async (body, signedIn = true) => {
  process.env.ENA_ADMIN_PASSWORD = "unit";
  const res = await admin(new Request("https://preview.test/api/admin/disco", {
    method: body ? "POST" : "GET", body: body && JSON.stringify(body), headers: signedIn ? { cookie: sessionCookie().split(";")[0] } : {},
  }));
  return { http: res.status, ...(await res.json()) };
};
const makeStuck = (ref) => pg.query("UPDATE orders SET metadata = jsonb_set(metadata, '{disco,state}', '\"stuck\"') WHERE reference = $1", [ref]);

test("the staff page needs a sign-in, says what is missing and never shows a key", async () => {
  assert.equal((await staff(null, false)).http, 401);
  assert.equal((await staff({ reference: "x" }, false)).http, 401);
  Object.assign(process.env, { DISCO_FEE_NAIRA: "", VTPASS_API_KEY: "visible-key" });
  const r = await staff();
  assert.equal(r.on, false);
  assert.deepEqual(r.checks.filter((c) => !c.ok).map((c) => c.name), ["Your fee", "Email"], "a made-up email key counts as none");
  assert.doesNotMatch(JSON.stringify(r), /visible-key/);
});

test("'Check and try again' finds a token that was already sold instead of buying another", async () => {
  world.vtpass.answer = "timeout";
  const { reference } = await post(init, purchase);
  await pay(reference);
  await makeStuck(reference);
  assert.equal((await staff({ reference })).ok, true);
  assert.equal((await receipt(reference)).disco.state, "delivered");
  assert.equal(sold(), 1);
});

test("'Check and try again' buys once more only when nothing was sold", async () => {
  world.vtpass.answer = "refused";
  const { reference } = await post(init, purchase);
  await pay(reference);
  await makeStuck(reference);
  world.vtpass.answer = "delivered";
  await Promise.all([staff({ reference }), staff({ reference })]);
  assert.equal((await receipt(reference)).disco.state, "delivered");
  assert.equal(Object.keys(world.vtpass.sold).length, 1);
});

test("a test copy names the settings that are missing, without values, and the live site says nothing", async () => {
  const read = async () => (await shop(new Request("https://preview.test/api/shop"), geo)).json();
  assert.equal("discosMissing" in (await read()), false);
  Object.assign(process.env, { CONTEXT: "deploy-preview", VTPASS_LIVE: "", VTPASS_API_KEY: "", VTPASS_SECRET_KEY: "visible", DISCO_FEE_NAIRA: "₦100" });
  const d = await read();
  assert.deepEqual(d.discosMissing, ["VTPASS_API_KEY", "PAYSTACK_SECRET_KEY must be a test key here", "DISCO_FEE_NAIRA (a plain number)"]);
  assert.doesNotMatch(JSON.stringify(d), /visible/);
  Object.assign(process.env, { PAYSTACK_SECRET_KEY: TEST_KEY, VTPASS_API_KEY: "unit", DISCO_FEE_NAIRA: "100" });
  assert.deepEqual([(await read()).discosMissing, (await read()).discos.feeKobo], [[], 10000]);
});

test("the VTpass self-test runs on test copies with the sandbox only", async () => {
  const selftest = (await import("../netlify/functions/disco-selftest.mts")).default;
  const run = (query = "") => selftest(new Request(`https://preview.test/api/disco/selftest${query}`));
  assert.equal((await run()).status, 404);
  process.env.CONTEXT = "deploy-preview";
  assert.equal((await run("?step=buy")).status, 404, "never with a live VTpass account");
  assert.equal(world.calls.length, 0);
  process.env.VTPASS_LIVE = "";
  const step = async (query) => (await run(query)).json();
  assert.equal((await step("")).balance, 1e6);
  assert.equal((await step("?step=meter")).name, "AD••• OK•••");
  const bought = await step("?step=buy");
  assert.equal(bought.sale.token, "2636-2054-4059-8275-7802");
  assert.equal((await step(`?step=requery&id=${bought.requestId}`)).ok, true);
  assert.ok(world.calls.every((c) => c.url.startsWith("https://sandbox.vtpass.com/")));
});

test("the live site sells Aba and Kano only after the owner says a real purchase worked", async () => {
  const ids = async () => (await discos()).list.map((d) => d.id);
  assert.equal((await ids()).length, 10);
  for (const disco of ["aba-electric", "kano-electric"]) {
    assert.equal((await post(check, { ...purchase, disco })).status, 503);
    assert.equal((await post(init, { ...purchase, disco })).status, 503);
  }
  process.env.DISCO_PROVEN = "kano-electric";
  assert.ok((await ids()).includes("kano-electric") && !(await ids()).includes("aba-electric"));
  assert.equal((await post(init, { ...purchase, disco: "kano-electric" })).status, 201);
  delete process.env.DISCO_PROVEN;
});
