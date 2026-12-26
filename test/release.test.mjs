// The release checks: they must notice a broken site, and never call a money change low risk.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { risk } from "../scripts/risk.mjs";
import { checkSite } from "../scripts/check-live.mjs";

const root = path.resolve(import.meta.dirname, "..");
const catalogue = JSON.parse(fs.readFileSync(path.join(root, "netlify/lib/shop.json"), "utf8")).products;
const COMMIT = "a".repeat(40);

/** A copy of the site. `broken` replaces the answer for some addresses: a status, or a body. */
async function look(broken = {}, options = {}) {
  const answers = {
    "/version.txt": COMMIT,
    "/api/shop": { checkout: true, testMode: true, products: catalogue },
    "/api/status": { checks: [{ name: "Database", state: "operational", detail: "" }] },
    ...broken,
  };
  const server = http.createServer((req, res) => {
    const url = req.url.split("?")[0];
    const answer = typeof answers[url] === "function" ? answers[url]() : answers[url];
    const file = path.join(root, "public", url);
    if (typeof answer === "number") res.writeHead(answer).end();
    else if (answer !== undefined) res.end(typeof answer === "string" ? answer : JSON.stringify(answer));
    else if (fs.existsSync(file) && fs.statSync(file).isFile()) res.end(fs.readFileSync(file));
    else res.writeHead(404).end();
  });
  await new Promise((r) => server.listen(0, r));
  try { return (await checkSite(`http://localhost:${server.address().port}`, { retryMs: 1, everyMs: 5, waitMs: 50, ...options })).problems; }
  finally { server.close(); server.closeAllConnections(); }
}

test("a healthy site has no problems", async () => {
  assert.deepEqual(await look({}, { commit: COMMIT }), []);
});

test("one lost request isn't reported, a page that stays down is", async () => {
  let calls = 0;
  assert.deepEqual(await look({ "/shop.html": () => (calls++ ? undefined : 503) }), []);
  assert.match((await look({ "/shop.html": 503 })).join(), /\/shop\.html doesn't open \(503\)/);
});

test("a page that opens a moment after the new version is published isn't reported, one that never opens is", async () => {
  let calls = 0;
  assert.deepEqual(await look({ "/shop.html": () => (calls++ < 2 ? 404 : undefined) }, { commit: COMMIT }), []);
  assert.match((await look({ "/shop.html": 404 }, { commit: COMMIT })).join(), /\/shop\.html doesn't open \(404\)/);
});

test("a wrong price, a missing product or a broken shop is reported", async () => {
  const p = catalogue.find((x) => x.priceNgn);
  const dearer = catalogue.map((x) => (x === p ? { ...x, priceNgn: x.priceNgn + 1 } : x));
  assert.match((await look({ "/api/shop": { checkout: true, testMode: true, products: dearer } })).join(), new RegExp(`${p.id} shows`));
  assert.match((await look({ "/api/shop": { checkout: true, testMode: true, products: catalogue.filter((x) => x !== p) } })).join(), /shop is missing/);
  assert.match((await look({ "/api/shop": "<html>Error</html>" })).join(), /\/api\/shop doesn't answer properly/);
});

test("a test copy that could charge real cards is reported", async () => {
  assert.match((await look({ "/api/shop": { checkout: true, testMode: false, products: catalogue } })).join(), /can charge real cards/);
});

test("a database that is down is reported", async () => {
  assert.match((await look({ "/api/status": { checks: [{ name: "Database", state: "degraded", detail: "slow" }] } })).join(), /Database: slow/);
});

test("a version that never arrives is reported", async () => {
  assert.match((await look({ "/version.txt": "b".repeat(40) }, { commit: COMMIT })).join(), /isn't running the newest version \(aaaaaaa\); it says bbbbbbb/);
  assert.match((await look({ "/version.txt": 404 }, { commit: COMMIT })).join(), /it says nothing/);
});

test("risk follows the most sensitive file", () => {
  assert.equal(risk(["ena-point-app/facts.md", "docs/DATA.md"]).tier, "low");
  assert.equal(risk(["ena-point-app/facts.md", "public/shop.html"]).tier, "look");
  assert.equal(risk(["public/shop.html", "netlify/lib/fulfil.mts"]).tier, "money");
  for (const file of ["netlify/lib/shop.json", "netlify/database/migrations/x/migration.sql", "services/ena-meter-backend/README.md", ".github/workflows/check.yml", "site/build.mjs", "ena-point-app/ios/CLAUDE.md", "ena-point-app/android/android/app/build.gradle", "ena-point-app/ios/ios/App/App.xcodeproj/project.pbxproj", "ena-point-app/ios/ios/App/App/Info.plist", ".mcp.json", "ena-point-app/AGENTS.md", "REVIEW.md", "site/settings.json", "package-lock.json"]) assert.equal(risk([file]).tier, "money", file);
  assert.equal(risk(["test/paystack.test.mjs"]).tier, "look");
  assert.equal(risk(["ena-point-app/ios/web/js/app.js", "ena-point-app/ios/README.md"]).tier, "look");
  assert.equal(risk(["something-new.txt"]).tier, "look");
});

test("the live site must take both naira and dollars, with real keys", async () => {
  const shop = (providers, testMode = false) => ({ "/api/shop": { checkout: true, testMode, providers, products: catalogue } });
  assert.deepEqual(await look(shop({ NGN: "paystack", USD: "stripe" }), { live: true }), []);
  assert.match((await look(shop({ NGN: "paystack", USD: null }), { live: true })).join(), /can't take dollars/);
  assert.match((await look(shop({ NGN: "stripe", USD: "stripe" }, true), { live: true })).join(), /test payment key/);
});

test("no form of a secret key gets past the scan", () => {
  // This repository itself must pass, the script included.
  assert.equal(spawnSync("bash", [path.join(root, "scripts/secrets.sh")], { cwd: root }).status, 0);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ena-secrets-"));
  const scan = (name, text) => {
    fs.writeFileSync(path.join(dir, name), text);
    execFileSync("git", ["add", "-A"], { cwd: dir });
    const { status, stdout } = spawnSync("bash", [path.join(root, "scripts/secrets.sh")], { cwd: dir, encoding: "utf8" });
    fs.rmSync(path.join(dir, name));
    if (status) assert.ok(stdout.includes(name) && !stdout.includes("abcdefgh"), "names the file, never the key");
    return status;
  };
  execFileSync("git", ["init", "-q"], { cwd: dir });
  const body = "abcdefghijklmnopqrstuvwxyz123456";
  const pem = ["-----BEGIN ", "PRIVATE KEY-----"].join("");
  for (const [name, text] of [
    ["a.js", `key = "sk_${"live"}_${body}"`], ["b.js", `rk_${"live"}_${body}`], ["c.env", `whsec${"_"}${body}`],
    ["d.txt", `SK${"_"}${body}`], ["e.env", `VTPASS_API_KEY${"="}${body}`],
    ["f.txt", `${pem}\n${body}`], ["g.txt", `${pem}\r\n${body}`], ["h.json", `{"key":"${pem}\\n${body}"}`],
    ["i.txt", Buffer.from(`${pem}\n${body}`).toString("base64")], ["j.p12", "\0\x01"], ["k.jks", "\0\x01"],
  ]) assert.equal(scan(name, text), 1, name);
  assert.equal(scan("ok.sh", `echo '${pem}'; echo "$KEY"; VTPASS_API_KEY=your-key; sk_live_...`), 0);
});

test("the website runs on your own machine, up to a paid order", async () => {
  const child = spawn(process.execPath, ["--no-warnings", path.join(root, "scripts/try-site.mjs"), "0"], { stdio: ["ignore", "pipe", "inherit"] });
  try {
    const base = String(await new Promise((r) => child.stdout.once("data", r))).trim();
    const order = await fetch(`${base}/api/shop/checkout`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ product: "battery-1kwh", quantity: 1, currency: "NGN", name: "Ada", email: "ada@example.com", phone: "08012345678", address: "1 Test Street", state: "FCT" }) }).then((r) => r.json());
    assert.match(order.url, /^http:\/\/localhost:\d+\/try\/pay\/SHOP-/);
    const back = await fetch(`${order.url}?as=success`);
    assert.match(back.url, /\/shop\/thank-you\?reference=SHOP-/);
    assert.match(await back.text(), /data-shop-result/);
    assert.equal((await fetch(`${base}/try/retry`)).status, 200);
    assert.equal((await fetch(`${base}/%E0`)).status, 400);
    await fetch(`${base}/try/set?sell=none`);
    assert.equal((await fetch(`${base}/api/shop`).then((r) => r.json())).checkout, false);
  } finally { child.kill(); }
});
