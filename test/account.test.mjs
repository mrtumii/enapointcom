import test from "node:test";
import assert from "node:assert/strict";
import { pg, world } from "./support/setup.mjs";

Object.assign(process.env, { ACCOUNTS: "on", RESEND_API_KEY: "re_unit" });
const code = (await import("../netlify/functions/account-code.mts")).default;
const account = (await import("../netlify/functions/account.mts")).default;
const shop = (await import("../netlify/functions/shop.mts")).default;

let ip = "";
const call = async (fn, path, body, key) => {
  const res = await fn(new Request(`https://preview.test/api/account${path}`, { method: body ? "POST" : "GET", body: body && JSON.stringify(body), headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) } }), { ip });
  return { status: res.status, ...(await res.json()) };
};
const ask = (email, purpose) => call(code, "/code", { email, purpose });
const newest = () => /^\d{6}/.exec(world.emails.at(-1).subject)[0];
const wrong = (c) => String((Number(c) + 1) % 1e6).padStart(6, "0");
/** Lets the next code be asked for now. */
const later = () => pg.query("UPDATE account_codes SET minute = -id, source = ''");
async function signIn(email) {
  await later();
  assert.equal((await ask(email)).status, 201);
  const r = await call(account, "/signin", { email, code: newest() });
  assert.equal(r.status, 201);
  return r.key;
}
const order = (ref, email, more = {}) => {
  const o = { status: "paid", meter: "4512889023", purpose: "meter-topup", kobo: 500000, fee: 0, meta: {}, ...more };
  return pg.query("INSERT INTO orders (reference, email, phone, meter_number, purpose, amount_kobo, service_charge_kobo, status, paid_at, metadata) VALUES ($1, $2, '0803', $3, $4, $5, $6, $7, now(), $8)", [ref, email, o.meter, o.purpose, o.kobo, o.fee, o.status, JSON.stringify(o.meta)]);
};

test("a code signs a phone in once, and only its fingerprint and the key's are stored", async () => {
  assert.equal((await ask(" Ada@Example.com ")).status, 201);
  assert.deepEqual(world.emails.at(-1).to, ["ada@example.com"]);
  const c = newest(), r = await call(account, "/signin", { email: "ada@example.com", code: `${c.slice(0, 3)} ${c.slice(3)}` });
  assert.equal(r.status, 201);
  assert.equal((await call(account, "", null, r.key)).email, "ada@example.com");
  assert.equal((await call(account, "/signin", { email: "ada@example.com", code: c })).status, 403); // used
  const stored = JSON.stringify([(await pg.query("SELECT * FROM account_codes")).rows, (await pg.query("SELECT * FROM account_sessions")).rows], (_, v) => (typeof v === "bigint" ? String(v) : v));
  assert.ok(!stored.includes(c) && !stored.includes(r.key));
});

test("five wrong guesses close a code, also when they arrive together", async () => {
  await ask("guess@example.com");
  const c = newest();
  const tries = await Promise.all(Array.from({ length: 12 }, () => call(account, "/signin", { email: "guess@example.com", code: wrong(c) })));
  assert.ok(tries.every((t) => t.status === 403));
  assert.equal((await call(account, "/signin", { email: "guess@example.com", code: c })).status, 403);
  assert.equal((await pg.query("SELECT tries FROM account_codes WHERE email = 'guess@example.com'")).rows[0].tries, 5);
});

test("a code is no good when it's old, replaced, for another address or for another purpose", async () => {
  await ask("old@example.com");
  const first = newest();
  assert.equal((await call(account, "/signin", { email: "ada@example.com", code: first })).status, 403);
  assert.equal((await call(account, "/delete", { email: "old@example.com", code: first })).status, 403);
  await later(); await ask("old@example.com");
  const second = newest();
  if (first !== second) assert.equal((await call(account, "/signin", { email: "old@example.com", code: first })).status, 403);
  await pg.query("UPDATE account_codes SET expires_at = now() WHERE email = 'old@example.com'");
  assert.equal((await call(account, "/signin", { email: "old@example.com", code: second })).status, 403);
});

test("an address gets one code a minute, five an hour and ten a day", async () => {
  const sent = () => world.emails.filter((e) => e.to[0] === "many@example.com").length;
  const both = await Promise.all([ask("many@example.com"), ask("many@example.com")]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
  for (let i = 0; i < 8; i++) { await later(); await ask("many@example.com"); }
  assert.equal(sent(), 5);
  await pg.query("UPDATE account_codes SET created_at = now() - interval '2 hours' WHERE email = 'many@example.com'");
  for (let i = 0; i < 8; i++) { await later(); await ask("many@example.com"); }
  assert.equal(sent(), 10);
});

test("an account sees every paid order that used its address, and nobody else's", async () => {
  const token = "26362054405982757802";
  await order("ENA-ACC1", "Ada@example.com");
  await order("ENA-ACC2", "ada@example.com", { purpose: "disco-token", meter: "1111111111111", kobo: 210000, fee: 10000, meta: { disco: { id: "ikeja-electric", name: "Ikeja Electric", type: "prepaid", holder: "AD••", state: "delivered", token, units: "13.3", requestId: "secret-request" } } });
  await order("ENA-ACC3", "ada@example.com", { purpose: "bill", meter: "", kobo: 100000, meta: { disco: { id: "mtn-data", name: "MTN data", kind: "data", account: "08030000000", plan: "1.5GB", state: "delivered", fields: { variation_code: "mtn-100mb-1000" } } } });
  await order("ENA-ACC4", "ada@example.com", { status: "pending" });
  await order("ENA-ACC5", "bola@example.com");
  const r = await call(account, "", null, await signIn("ada@example.com"));
  const by = Object.fromEntries(r.orders.map((o) => [o.order.reference, o]));
  assert.deepEqual(Object.keys(by).sort(), ["ENA-ACC1", "ENA-ACC2", "ENA-ACC3"]);
  assert.equal(by["ENA-ACC2"].disco.token, token);
  assert.deepEqual(by["ENA-ACC2"].again, { kind: "power", disco: "ikeja-electric", type: "prepaid", meterNumber: "1111111111111", amount: 2000 });
  assert.deepEqual(by["ENA-ACC3"].again, { kind: "data", service: "mtn-data", account: "08030000000", plan: "mtn-100mb-1000" });
  assert.doesNotMatch(JSON.stringify(r), /secret-request|bola/);
});

test("saved meters come back clean, and only to their own account", async () => {
  const [ada, bola] = [await signIn("ada2@example.com"), await signIn("bola@example.com")];
  const saved = { version: 0, meters: [{ number: "4512889023", label: "Home", id: 4, remind: true }, { number: "<b>" }], places: [{ disco: "ikeja-electric", type: "postpaid", number: "1111111111111", label: "x".repeat(99), extra: 1 }], hidden: ["ena|prepaid|1", 5], more: "no" };
  assert.equal((await call(account, "/saved", saved, ada)).status, 200);
  assert.equal((await call(account, "/saved", saved, ada)).status, 409); // written over a version it hadn't seen
  assert.deepEqual((await call(account, "", null, ada)).saved, { meters: [{ number: "4512889023", label: "Home" }], places: [{ disco: "ikeja-electric", type: "postpaid", number: "1111111111111", label: "x".repeat(30) }], hidden: ["ena|prepaid|1"] });
  assert.deepEqual((await call(account, "", null, bola)).saved, { meters: [], places: [], hidden: [] });
});

test("without a good key nothing is shown or saved", async () => {
  const key = await signIn("key@example.com");
  for (const bad of [undefined, "ena_app_x", `${key.slice(0, -1)}${key.endsWith("A") ? "B" : "A"}`]) {
    assert.equal((await call(account, "", null, bad)).status, 401);
    assert.equal((await call(account, "/saved", {}, bad)).status, 401);
  }
  await call(account, "/signout", {}, key);
  assert.equal((await call(account, "", null, key)).status, 401);
  const other = await signIn("key@example.com");
  await pg.query("UPDATE account_sessions SET expires_at = now() - interval '1 second'");
  assert.equal((await call(account, "", null, other)).status, 401);
});

test("using the app keeps a phone signed in, and an eleventh phone signs out the oldest", async () => {
  const keys = [];
  const { openSession } = await import("../netlify/lib/account.mts");
  for (let i = 0; i < 11; i++) keys.push(await openSession("phones@example.com"));
  assert.equal((await call(account, "", null, keys[0])).status, 401);
  await pg.query("UPDATE account_sessions SET expires_at = now() + interval '3 days'");
  assert.equal((await call(account, "", null, keys[1])).status, 200);
  const { rows } = await pg.query("SELECT count(*)::int AS n FROM account_sessions WHERE expires_at > now() + interval '80 days'");
  assert.equal(rows[0].n, 1);
});

test("deleting needs its own code, signs out every phone and keeps the payment records", async () => {
  const email = "leave@example.com";
  await order("ENA-ACC6", email);
  const keys = [await signIn(email), await signIn(email)];
  assert.equal((await call(account, "/delete", { email, code: "000000" }, keys[0])).status, 403);
  await ask(email, "delete");
  assert.equal((await call(account, "/delete", { email, code: newest() })).status, 200);
  for (const k of keys) assert.equal((await call(account, "", null, k)).status, 401);
  assert.equal((await pg.query("SELECT 1 FROM accounts WHERE email = $1", [email])).rows.length, 0);
  assert.equal((await pg.query("SELECT 1 FROM orders WHERE reference = 'ENA-ACC6'")).rows.length, 1);
});

test("switched off, accounts can't be made or read, but can still be deleted", async () => {
  const email = "off@example.com", key = await signIn(email), mails = world.emails.length;
  const offered = async () => (await (await shop(new Request("https://preview.test/api/shop"), {})).json()).accounts;
  assert.equal(await offered(), true);
  delete process.env.ACCOUNTS;
  assert.equal(await offered(), false);
  assert.equal((await ask("new@example.com")).status, 503);
  assert.equal((await call(account, "", null, key)).status, 503);
  assert.equal(world.emails.length, mails);
  assert.equal((await ask(email, "delete")).status, 201);
  assert.equal((await call(account, "/delete", { email, code: newest() })).status, 200);
  process.env.ACCOUNTS = "on";
  process.env.RESEND_API_KEY = "placeholder";
  assert.equal(await offered(), false); // no code could be sent
  process.env.RESEND_API_KEY = "re_unit";
});

test("plus tags and dots don't get around the limit, and odd addresses are refused", async () => {
  const sent = () => world.emails.length, before = sent();
  for (const e of ["fl.ood+1@gmail.com", "flood+2@gmail.com", "f.l.o.o.d@googlemail.com"]) await ask(e);
  assert.equal(sent(), before + 1);
  for (const e of ["v1<ada@example.com>", "a,b@example.com", "a b@example.com", "a\u0000@example.com", "a\r\nbcc:x@example.com", "é@example.com"]) assert.equal((await ask(e)).status, 400, e);
  const form = await code(new Request("https://preview.test/api/account/code", { method: "POST", body: JSON.stringify({ email: "other@example.com" }) }), {}); // what another website can send
  assert.equal(form.status, 415);
});

test("one internet address and the whole site have a ceiling, and staff are told", async () => {
  await pg.query("DELETE FROM account_codes");
  ip = "203.0.113.9";
  const answers = [];
  for (let i = 0; i < 32; i++) answers.push((await ask(`p${i}@example.com`)).status);
  assert.deepEqual([answers.filter((s) => s === 201).length, answers.at(-1)], [30, 409]);
  ip = "";
  for (let i = 0; i < 72; i++) answers.push((await ask(`q${i}@example.com`)).status);
  assert.equal(answers.filter((s) => s === 201).length, 100);
  assert.equal(world.emails.filter((e) => /reached their limit/.test(e.subject)).length, 1);
  await pg.query("DELETE FROM account_codes WHERE id IN (SELECT id FROM account_codes WHERE purpose = 'signin' LIMIT 3)");
  for (let i = 0; i < 3; i++) await ask(`r${i}@example.com`);
  assert.equal(world.emails.filter((e) => /reached their limit/.test(e.subject)).length, 1); // not again the same day
  await pg.query("DELETE FROM account_codes");
});

test("asking to delete an address without an account answers the same and emails nobody", async () => {
  await signIn("real@example.com");
  const before = world.emails.length;
  const [a, b] = [await ask("real@example.com", "delete"), await ask("nobody@example.com", "delete")];
  assert.deepEqual(a, b);
  assert.deepEqual(world.emails.slice(before).map((e) => e.to[0]), ["real@example.com"]);
});

test("a lost phone can be signed out from another", async () => {
  const [lost, here] = [await signIn("lost@example.com"), await signIn("lost@example.com")];
  assert.equal((await call(account, "/others", {}, here)).status, 200);
  assert.equal((await call(account, "", null, lost)).status, 401);
  assert.equal((await call(account, "", null, here)).status, 200);
});

test("a name cut through an emoji is still stored, and old codes are tidied away", async () => {
  const key = await signIn("emoji@example.com");
  const label = "x".repeat(29) + "🏠🏠";
  assert.equal((await call(account, "/saved", { version: 0, meters: [{ number: "4512889023", label: `\u0000${label}\ud83c` }] }, key)).status, 200);
  assert.equal((await call(account, "", null, key)).saved.meters[0].label, "x".repeat(29) + "🏠");
  await pg.query("UPDATE account_codes SET created_at = now() - interval '3 days'");
  await (await import("../netlify/functions/account-tidy.mts")).default();
  assert.equal((await pg.query("SELECT 1 FROM account_codes")).rows.length, 0);
});

test("the answer is the same whether or not an address has an account", async () => {
  await signIn("known@example.com"); await later();
  assert.deepEqual(await ask("known@example.com"), await ask("unknown@example.com"));
});
