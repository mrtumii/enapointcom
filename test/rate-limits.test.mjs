// Every public, unauthenticated write or lookup must carry a per-client rate limit,
// so a flood of requests can't brute-force the console, spam the database, enumerate
// meters or run up the payment providers. These broke before the 2026-12 security review.
import test from "node:test";
import assert from "node:assert/strict";

const load = async (name) => (await import(`../netlify/functions/${name}.mts`)).config;

// name -> the most requests one client may make per 60s window.
const LIMITED = {
  "admin-session": 15,
  "payments-initialize": 10,
  "payments-quote": 30,
  "founding50-checkout": 10,
  "contact": 10,
  "grid-requests": 10,
  "partners-apply": 10,
  "meters-verify": 20,
  "meters-register": 30, // partners register several at once
  // Already limited before the review; kept here so a removal is caught.
  "help": 6,
  "meter-check": 12,
  "disco-initialize": 10,
  "shop-checkout": 20,
  "shop-session": 60,
};

for (const [name, limit] of Object.entries(LIMITED)) {
  test(`${name} is rate limited per client`, async () => {
    const { rateLimit } = await load(name);
    assert.ok(rateLimit, `${name} has no rateLimit in its config`);
    assert.equal(rateLimit.windowSize, 60, `${name}: expected a 60s window`);
    assert.equal(rateLimit.windowLimit, limit, `${name}: expected ${limit} per window`);
    assert.deepEqual(rateLimit.aggregateBy, ["ip", "domain"], `${name}: limit per ip + domain`);
  });
}
