// "Check a meter" on /meter, run in a tiny stand-in for the browser page.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../public/assets/js/meter-live.js", import.meta.url), "utf8");

async function check(live) {
  let submit;
  const out = { innerHTML: "", querySelector: () => ({ style: {} }) };
  const form = { querySelector: () => ({ value: "4512889023" }), addEventListener: (_, fn) => { submit = fn; } };
  const host = { querySelector: (s) => (s === "[data-live-form]" ? form : out) };
  vm.runInNewContext(source, {
    window: {}, document: { querySelector: () => host, getElementById: () => null },
    fetch: async () => ({ ok: true, json: async () => ({ live }) }),
  });
  submit({ preventDefault() {} });
  await new Promise((r) => setTimeout(r, 10));
  return out.innerHTML;
}

test("a meter that has reported shows its balance and when it last reported", async () => {
  const html = await check({ online: true, remainingKwh: 84.6, powerKw: 1.2, energyKwh: 1200.5, updatedAt: new Date(Date.now() - 5 * 60000).toISOString() });
  assert.match(html, /84\.6/);
  assert.match(html, /5 min ago/);
});

test("an offline meter says its reading is an old one", async () => {
  const html = await check({ online: false, remainingKwh: 3, updatedAt: new Date(Date.now() - 3 * 3600000).toISOString() });
  assert.match(html, /3 h ago/);
  assert.match(html, /last reading it sent/);
});
