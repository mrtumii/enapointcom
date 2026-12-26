// The website's "Delete your account" page (Google Play asks for one), against the real functions.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { serveSite, server, shopIs } from "./server.mjs";
import { pg, world } from "../../../test/support/setup.mjs";

let chromium;
try { ({ chromium } = createRequire(import.meta.url)("playwright")); } catch { /* not installed here */ }

test("an account can be deleted on the website, also while accounts are switched off", { skip: !chromium && "Playwright isn't installed" }, async () => {
  shopIs({ accounts: false }); serveSite();
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch();
  try {
    await pg.query("INSERT INTO accounts (email) VALUES ('web@example.com')");
    const page = await browser.newPage({ viewport: { width: 360, height: 800 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
    await page.route(/googleapis|gstatic/, (r) => r.abort());
    await page.goto(`http://localhost:${server.address().port}/delete-account`);
    await page.getByLabel("Email").fill("Web@example.com");
    await page.getByRole("button", { name: "Email me a code" }).click();
    await page.getByText("a code is on its way").waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/account-7-website.png` });
    const code = /^\d{6}/.exec(world.emails.at(-1).subject)[0];
    await page.getByLabel("6-digit code").fill(code === "111111" ? "222222" : "111111");
    await page.getByRole("button", { name: "Delete my account" }).click();
    await page.getByText("That code isn't right").waitFor();
    await page.getByLabel("6-digit code").fill(code);
    await page.getByRole("button", { name: "Delete my account" }).click();
    await page.getByText("Your account is deleted").waitFor();
    assert.equal((await pg.query("SELECT 1 FROM accounts WHERE email = 'web@example.com'")).rows.length, 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  } finally { await browser.close(); server.close(); server.closeAllConnections(); }
});
