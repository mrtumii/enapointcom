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

// A few of VTpass's own sample plans, with its two oddities: a price below a round number, and one code at two prices.
const PLANS = {
  "mtn-data": [["mtn-100mb-1000", "N1000 1.5GB - 30 days", "1000.00"], ["mtn-10mb-100", "N100 100MB - 24 hrs", "100.00"], ["mtn-50mb-200", "N200 200MB - 2 days", "200.00"], ["mtn-1gb-600", "N600 1GB - 7 days", "600.00"], ["mtn-1tb-year", "N100,000 1TB - 1 year", "100000.00"],
    ["mtn-1-5gb-7", "N1,000 1.5GB - 7 days", "1000.00"], ["mtn-2gb-30", "N1,500 2GB - 30 days", "1500.00"], ["mtn-7gb-30", "N3,500 7GB - 30 days", "3500.00"], ["mtn-20gb-30", "N7,500 20GB - 30 days", "7500.00"]],
  "airtel-data": [["airt-50", "50 Naira - 25MB - 1Day", "49.99"], ["airt-1000", "1,000 Naira - 1.5GB - 30 Days", "999.00"]],
  "glo-data": [["glo100", "N100 105MB - 2 days", "100"], ["glo-mega-75000", "N75000 - 225GB", "75000"], ["glo-mega-75000", "N100000 - 300GB", "100000"]],
  dstv: [["dstv-padi", "DStv Padi N4,400", "4400.00"], ["dstv-yanga", "DStv Yanga N6,000", "6000.00"], ["dstv-confam", "DStv Confam N11,000", "11000.00"], ["dstv79", "DStv Compact N19,000", "19000.00"]],
  gotv: [["gotv-lite", "GOtv Lite N410", "410.00"]],
  startimes: [["nova", "Nova - 900 Naira - 1 Month", "900.00"]],
  "smile-direct": [["516", "FlexiDaily 1GB for 1 day - 510 Naira", "510.00"]],
  spectranet: [["vt-1000", "Spectranet N1,000", "1000.00"]],
  waec: [["waecdirect", "WASSCE", "900.00"]],
  jamb: [["utme-mock", "UTME PIN (with mock)", "7700.00"], ["utme-no-mock", "UTME PIN (without mock)", "6200.00"]],
};

/** What the fake providers hold, and every request they saw. */
export const world = { transactions: {}, refunds: [], refundAnswer: "pending", paystackDown: false, calls: [], emails: [], meters: {}, credits: {}, metersDown: false,
  vtpass: { balance: 1e6, sold: {}, answer: "delivered" } };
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
    if (u.endsWith("/refund")) {
      const b = JSON.parse(body), { refundAnswer } = world;
      if (refundAnswer === "low balance") return Response.json({ status: false, message: "Insufficient balance to fulfill this refund. Please top up." }, { status: 400 });
      if (world.refunds.some((r) => r.reference === b.reference)) return Response.json({ status: false, message: "already exists" }, { status: 409 });
      const refund = { id: world.refunds.length + 1, transaction: Number(b.transaction), reference: b.reference, amount: b.amount, merchant_note: b.merchant_note, status: refundAnswer === "lost" ? "pending" : refundAnswer };
      world.refunds.push(refund);
      if (refundAnswer === "lost") throw new Error("timeout");
      return Response.json({ status: true, data: refund });
    }
    if (u.includes("/refund?")) {
      const id = Number(new URL(u).searchParams.get("transaction"));
      return Response.json({ status: true, data: world.refunds.filter((r) => r.transaction === id) });
    }
    const tx = world.transactions[decodeURIComponent(u.split("/verify/")[1])];
    return tx ? Response.json({ status: true, data: tx }) : Response.json({ status: false, message: "not found" }, { status: 404 });
  }
  if (u.startsWith("https://api.stripe.com/")) {
    const p = new URLSearchParams(body);
    return Response.json({ id: "cs_test_abcdefghijkl", url: "https://checkout.stripe.com/x", amount_total: Number(p.get("line_items[0][price_data][unit_amount]")) * Number(p.get("line_items[0][quantity]")) });
  }
  if (/^https:\/\/(sandbox\.)?vtpass\.com\/api\//.test(u)) {
    const v = world.vtpass;
    const action = u.split("/api/")[1];
    if (action.startsWith("service-variations")) {
      const list = PLANS[new URL(u).searchParams.get("serviceID")];
      return Response.json(list ? { response_description: "000", content: { varations: list.map(([variation_code, name, variation_amount]) => ({ variation_code, name, variation_amount, fixedPrice: "Yes" })) } } : { code: "011" });
    }
    if (action === "balance") return Response.json({ code: 1, contents: { balance: v.balance } });
    const b = JSON.parse(body);
    if (action === "merchant-verify/smile/email") {
      return Response.json(b.billersCode === "ada@smile.test" ? { code: "000", content: { Customer_Name: "ADA OKAFOR", AccountList: { Account: [{ AccountId: "1402000001" }], NumberOfAccounts: 1 } } } : { code: "000", content: { error: "Not found" } });
    }
    if (action === "merchant-verify" && ["dstv", "gotv", "startimes", "jamb"].includes(b.serviceID)) {
      const known = b.billersCode === (b.serviceID === "jamb" ? "0123456789" : "1212121212") && (b.serviceID !== "jamb" || b.type);
      return Response.json({ code: "000", content: !known ? { error: "Invalid number", WrongBillersCode: true }
        : { Customer_Name: "ADA OKAFOR", ...(b.serviceID === "dstv" ? { Status: "ACTIVE", Current_Bouquet: "DStv Yanga", Renewal_Amount: v.renewal ?? 6000 } : {}) } });
    }
    if (action === "merchant-verify") {
      return Response.json({ code: "000", content: b.billersCode === "1111111111111"
        ? { Customer_Name: "ADA OKAFOR", Address: "1 Secret Street", Min_Purchase_Amount: 500, WrongBillersCode: false }
        : { error: "This meter is not correct", WrongBillersCode: true } });
    }
    if (v.answer === "duplicate" && (action === "pay" || action === "requery")) return Response.json({ code: "019" }); // sells nothing
    const bill = b.serviceID ?? v.sold[b.request_id]?.serviceID;
    if (bill && !/electric$/.test(bill) && v.answer !== "refused" && action !== "balance") {
      const got = { code: "000", content: { transactions: { status: v.pending ? "pending" : "delivered" } }, purchased_code: "",
        ...(v.noPin ? {} : bill === "waec" ? { purchased_code: "Serial No:WRN123456790, pin: 098765432112", cards: [{ Serial: "WRN123456790", Pin: "098765432112" }] }
          : bill === "jamb" ? { purchased_code: "Pin : 3678251321392432", Pin: "Pin : 3678251321392432" }
          : bill === "waec-registration" ? { purchased_code: "Token: 0100070365657400875", tokens: ["0100070365657400875"] }
          : bill === "spectranet" ? { cards: [{ serialNumber: "2024122310002159", pin: "08318586", expiresOn: "2028-12-23", instructions: null }] } : {}) };
      if (action === "pay") { v.sold[b.request_id] = b; if (v.answer === "timeout") throw new Error("timeout"); }
      return Response.json(got);
    }
    const receipt = { code: "000", content: { transactions: { status: "delivered" } }, purchased_code: "Token : 26362054405982757802", Units: "13.3" };
    if (action === "requery") return Response.json(v.requery ? { code: v.requery } : v.sold[b.request_id] ? receipt : { code: "015" });
    // pay: "timeout" sells the token but the answer is lost; "refused" sells nothing.
    if (v.answer === "refused") return Response.json({ code: "018" });
    v.sold[b.request_id] = b;
    if (v.answer === "timeout") throw new Error("timeout");
    return Response.json(receipt);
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
