// Serves the app's screens next to the website's real functions, on an in-memory database with a
// fake Paystack, supplier and meter service (test/support/setup.mjs at the repository root).
//   npm run preview, then open http://localhost:4599
// No real keys, money or meters. The payment page itself (Paystack or Stripe) is not part of the preview.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { pg, world } from "../../../test/support/setup.mjs";

const root = path.resolve(import.meta.dirname, "../../..");
const app = path.resolve(import.meta.dirname, "../web");
let web = app;
/** Serves the website's own pages instead of the app's screens. For the preview: ENA_SERVE=site npm run preview */
export const serveSite = () => { web = path.join(root, "public"); };
if (process.env.ENA_SERVE === "site") serveSite();
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", webp: "image/webp", svg: "image/svg+xml", woff2: "font/woff2" };
const fake = (kind) => ["sk", kind, "unit"].join("_"); // made up, only shaped like a key

let sellsUnits = true;
/** wallet: the wallet on (needs accounts, and disco or bills). invites: Refer & Earn on (needs accounts). accounts: optional accounts on. units: ENA top-ups on. disco: Disco tokens on. bills: airtime, data, TV, internet and exam PINs on. app: whether the app version may sell them. */
export function shopIs({ units = true, disco = false, bills = false, paystack = true, app = true, accounts = false, invites = false, wallet = false } = {}) {
  sellsUnits = app;
  for (const k of ["PAYSTACK_SECRET_KEY", "ENA_STRIPE_SECRET_KEY", "ENA_METER_BACKEND_URL", "ENA_METER_BACKEND_KEY", "DISCO_FEE_NAIRA", "BILLS_FEES", "VTPASS_LIVE", "VTPASS_API_KEY", "VTPASS_SECRET_KEY", "VTPASS_PUBLIC_KEY", "ACCOUNTS", "INVITES", "WALLET", "WALLET_APPROVED"]) delete process.env[k];
  Object.assign(process.env, { CONTEXT: "production", RESEND_API_KEY: "re_unit" });
  if (accounts) process.env.ACCOUNTS = "on";
  if (wallet) Object.assign(process.env, { WALLET: "on", WALLET_APPROVED: "preview only" });
  if (invites) process.env.INVITES = "on";
  if (paystack) process.env.PAYSTACK_SECRET_KEY = fake("live"); else process.env.ENA_STRIPE_SECRET_KEY = fake("live");
  if (units) Object.assign(process.env, { ENA_METER_BACKEND_URL: "https://meters.test", ENA_METER_BACKEND_KEY: "unit" });
  if (disco) process.env.DISCO_FEE_NAIRA = "100";
  if (bills) process.env.BILLS_FEES = "airtime=0, data=0, tv=100, internet=100, exam=100";
  if (disco || bills) Object.assign(process.env, { VTPASS_LIVE: "true", VTPASS_API_KEY: "unit", VTPASS_SECRET_KEY: "unit", VTPASS_PUBLIC_KEY: "unit" });
}

export async function seed() {
  await pg.query("INSERT INTO meters (meter_number, status, holder_name) VALUES ('4512889023', 'verified', 'Musa Bello'), ('4512889977', 'verified', 'Musa Bello') ON CONFLICT DO NOTHING");
  await pg.query("UPDATE meters SET acrel_meter_sn = meter_number WHERE acrel_meter_sn IS NULL");
  for (const [sn, left, load, total] of [["4512889023", 84.6, 1.24, 1200.5], ["4512889977", 6.2, 0.31, 845.1]]) {
    world.meters[sn] = { ready: true };
    await pg.query("INSERT INTO meter_telemetry (meter_sn, gateway_sn, state, metrics, read_at, updated_at) VALUES ($1, 'GW1', 'ONLINE', $2, now()::text, now() - interval '4 minutes') ON CONFLICT DO NOTHING",
      [sn, JSON.stringify({ BasePowRema: left, P: load, EPI: total })]);
  }
}

const routes = [];
for (const file of fs.readdirSync(path.join(root, "netlify/functions"))) {
  const src = fs.readFileSync(path.join(root, "netlify/functions", file), "utf8");
  if (!/path: [["]/.test(src)) continue;
  const mod = await import(pathToFileURL(path.join(root, "netlify/functions", file)));
  for (const p of [mod.config.path].flat().filter(Boolean)) {
    routes.push({ fn: mod.default, methods: mod.config.method && [mod.config.method].flat(), keys: [...p.matchAll(/:(\w+)/g)].map((m) => m[1]), re: new RegExp(`^${p.replace(/:\w+/g, "([^/]+)")}$`), fixed: !p.includes(":") });
  }
}
routes.sort((a, b) => b.fixed - a.fixed);

export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "https://www.enapoint.com");
  if (url.pathname.startsWith("/api/")) {
    for (const r of routes) {
      const m = r.re.exec(url.pathname);
      if (!m || (r.methods && !r.methods.includes(req.method))) continue;
      const chunks = []; for await (const c of req) chunks.push(c);
      const answer = await r.fn(new Request(url, { method: req.method, headers: { "content-type": "application/json", cookie: req.headers.cookie ?? "", ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}) }, body: chunks.length ? Buffer.concat(chunks) : undefined }),
        { params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])), geo: { country: { code: "NG" } } });
      res.writeHead(answer.status, { "content-type": "application/json", ...(answer.headers.get("set-cookie") ? { "set-cookie": answer.headers.get("set-cookie") } : {}) });
      return res.end(await answer.text());
    }
    res.writeHead(404); return res.end("not found");
  }
  const asked = path.join(web, url.pathname.endsWith("/") ? `${url.pathname}index.html` : path.normalize(url.pathname));
  const file = web !== app && !path.extname(asked) ? `${asked}.html` : asked; // the website's addresses have no .html
  if (!file.startsWith(web) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": TYPES[file.split(".").pop()] ?? "application/octet-stream" });
  const text = fs.readFileSync(file);
  res.end(url.pathname === "/js/version.js" ? String(text).replace(/SELLS_UNITS = \w+/, `SELLS_UNITS = ${sellsUnits}`) : text);
});

if (process.argv[1] === import.meta.filename) {
  shopIs({ units: true, disco: true, bills: true, accounts: true, invites: true, wallet: true });
  await seed();
  server.listen(4599, () => console.log("http://localhost:4599"));
}
