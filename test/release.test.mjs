// The release checks: they must notice a broken site, and never call a money change low risk.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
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
  for (const file of ["netlify/lib/shop.json", "netlify/database/migrations/x/migration.sql", "services/ena-meter-backend/README.md", ".github/workflows/check.yml", ".mcp.json", "ena-point-app/AGENTS.md", "REVIEW.md", "site/settings.json", "package-lock.json"]) assert.equal(risk([file]).tier, "money", file);
  assert.equal(risk(["test/paystack.test.mjs"]).tier, "look");
  assert.equal(risk(["something-new.txt"]).tier, "look");
});
