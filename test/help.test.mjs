import test from "node:test";
import assert from "node:assert/strict";
import { pg, world } from "./support/setup.mjs";

process.env.RESEND_API_KEY = "unit";
const help = (await import("../netlify/functions/help.mts")).default;
await pg.query(`INSERT INTO orders (reference, email, phone, meter_number, amount_kobo, status) VALUES ('ENA-HELPTEST01', 'buyer@example.com', '0803', '4512889023', 500000, 'paid')`);

const ask = async (body) => {
  const res = await help(new Request("https://preview.test/api/help", { method: "POST", body: JSON.stringify(body) }));
  return { status: res.status, ...(await res.json()) };
};
const cases = async () => (await pg.query("SELECT * FROM contact_messages WHERE topic = 'support'")).rows;

test("asking for help gives a case number, saves it for staff and emails both sides once", async () => {
  const body = { reference: "ENA-HELPTEST01", message: "My units have not arrived" };
  const [a, b] = [await ask(body), await ask(body)];
  assert.match(a.caseNumber, /^HELP-[A-Z2-9]{7}$/);
  assert.equal(a.caseNumber, b.caseNumber);
  const rows = await cases();
  assert.equal(rows.length, 1);
  assert.match(rows[0].message, /meter 4512889023/);
  assert.deepEqual(world.emails.map((e) => e.to[0]).sort(), ["buyer@example.com", "info@enapoint.com"]);
});

test("the answer never shows the customer's details", async () => {
  const a = await ask({ reference: "ENA-HELPTEST01", message: "Another question here" });
  assert.doesNotMatch(JSON.stringify(a), /buyer@example|0803|4512889023/);
});

test("unknown orders and empty messages are refused", async () => {
  assert.equal((await ask({ reference: "ENA-NOPE", message: "Where is it?" })).status, 404);
  assert.equal((await ask({ reference: "ENA-HELPTEST01", message: " " })).status, 400);
});
