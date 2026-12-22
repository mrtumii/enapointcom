// Runs the Netlify functions against an in-memory Postgres (PGlite) with the real
// migrations, and a fake Paystack/Stripe/Resend behind fetch. No network, no real keys.
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { PGlite } from "@electric-sql/pglite";

const root = path.resolve(import.meta.dirname, "../..");
export const pg = new PGlite();
const dir = path.join(root, "netlify/database/migrations");
for (const name of fs.readdirSync(dir).sort()) await pg.exec(fs.readFileSync(path.join(dir, name, "migration.sql"), "utf8"));

const sql = async (strings, ...values) =>
  (await pg.query(strings.reduce((q, s, i) => q + (i ? `$${i}` : "") + s, ""), values)).rows;
globalThis.__enaTestDb = { sql };
registerHooks({
  resolve: (specifier, context, next) => (specifier === "@netlify/database"
    ? { url: "data:text/javascript,export const getDatabase = () => globalThis.__enaTestDb;", shortCircuit: true } : next(specifier, context)),
});

/** What the fake providers hold, and every request they saw. */
export const world = { transactions: {}, paystackDown: false, calls: [], emails: [], meters: {}, credits: {}, metersDown: false };
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  const body = init.body ? String(init.body) : "";
  world.calls.push({ url: u, body });
  if (u.startsWith("https://api.paystack.co/")) {
    if (world.paystackDown) throw new Error("unreachable");
    if (u.endsWith("/transaction/initialize")) {
      const b = JSON.parse(body);
      world.transactions[b.reference] = { id: Object.keys(world.transactions).length + 1000, reference: b.reference, amount: b.amount, currency: "NGN", status: "abandoned" };
      return Response.json({ status: true, data: { authorization_url: `https://checkout.paystack.com/${b.reference}`, access_code: "x" } });
    }
    const tx = world.transactions[decodeURIComponent(u.split("/verify/")[1])];
    return tx ? Response.json({ status: true, data: tx }) : Response.json({ status: false, message: "not found" }, { status: 404 });
  }
  if (u.startsWith("https://api.stripe.com/")) {
    const p = new URLSearchParams(body);
    return Response.json({ id: "cs_test_abcdefghijkl", url: "https://checkout.stripe.com/x", amount_total: Number(p.get("line_items[0][price_data][unit_amount]")) * Number(p.get("line_items[0][quantity]")) });
  }
  if (u.startsWith("https://meters.test/api/admin/meters/")) {
    if (world.metersDown) throw new Error("unreachable");
    const [number, action] = u.split("/meters/")[1].split("/");
    if (!world.meters[number]) return Response.json({ success: "0", errorMsg: "Meter not found" }, { status: 404 });
    if (action === "ready") return Response.json({ success: "1", data: { ready: world.meters[number].ready } });
    if (action === "credit") {
      const b = JSON.parse(body);
      world.credits[b.reference] = b.kwh; // the service counts each reference once
      return Response.json({ success: "1", data: { applied: true } });
    }
  }
  if (u.startsWith("https://api.resend.com/")) { world.emails.push(JSON.parse(body)); return Response.json({ id: "e" }); }
  throw new Error("unexpected request " + u);
};
