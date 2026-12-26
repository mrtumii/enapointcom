// Buys electricity and bills on the website's own pages, like a customer on a cheap Android phone.
// It lives beside the app's tests because both use the same stand-in for Paystack and VTpass, and the
// same browser. Set SHOTS=<folder> to save screenshots.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { serveSite, server, shopIs } from "./server.mjs";
import { pg, world } from "../../../test/support/setup.mjs";

let chromium;
try { ({ chromium } = createRequire(import.meta.url)("playwright")); } catch { /* not installed here */ }
const opts = { skip: !chromium && "Playwright isn't installed" };
const SHOTS = process.env.SHOTS;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

let browser, base;
test.before(async () => {
  if (!chromium) return;
  serveSite();
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
  browser = await chromium.launch();
});
test.after(async () => { await browser?.close(); server.close(); server.closeAllConnections(); });

async function open(address, size = { width: 360, height: 800 }) {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: SHOTS ? 2 : 1, isMobile: size.width < 700, hasTouch: size.width < 700 });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.route(/fonts\.g|checkout\.paystack\.com/, (r) => r.fulfill({ contentType: "text/html", body: "<h1>Paystack</h1>" }));
  await page.goto(base + address);
  page.press1 = (name) => page.getByRole("button", { name, exact: true }).click();
  page.shot = async (name, fullPage = false) => { if (SHOTS) { await page.waitForTimeout(1300); await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); } };
  /** Pays for the order on the pretend Paystack page and comes back to the website. */
  page.payNow = async () => {
    await page.waitForURL(/checkout\.paystack\.com/);
    const reference = page.url().split("/").pop();
    world.transactions[reference].status = "success";
    await page.goto(`${base}/pay/return.html?reference=${reference}`);
  };
  return page;
}
const fits = async (page) => {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the page scrolls sideways");
  assert.deepEqual(page.errors, []);
};

test("nothing is offered while nothing is on sale", opts, async () => {
  shopIs({ units: false });
  const page = await open("/bills");
  await page.getByText(/please don't send money/).waitFor();
  assert.equal(await page.getByRole("button", { name: "Airtime" }).count(), 0);
  await page.goto(`${base}/`);
  await page.getByText("Power made where you use it").waitFor();
  assert.equal(await page.locator("[data-sell]").isVisible(), false);
  await fits(page);
});

test("the home page leads with what is on sale, and only that", opts, async () => {
  shopIs({ units: false, disco: true, bills: true });
  process.env.BILLS_FEES = "airtime=0, data=0, tv=100, internet=100";
  for (const [name, size] of [["home-phone"], ["home-desktop", { width: 1280, height: 800 }]]) {
    const page = await open("/", size);
    const tiles = page.locator("[data-sell] li:visible");
    await tiles.first().waitFor();
    assert.deepEqual((await tiles.allInnerTexts()).map((x) => x.trim()), ["Electricity", "Airtime", "Data", "TV", "Internet"]);
    await page.shot(name);
    const last = await tiles.last().boundingBox();
    assert.ok(last.y + last.height <= page.viewportSize().height, `${name}: the services are below the first screen`);
    await fits(page);
    await tiles.getByText("Airtime").click();
    await page.locator("[data-bill-other] h2", { hasText: "Airtime" }).waitFor();
  }
  for (const lang of ["fr", "ar"]) {
    const page = await open(`/${lang}/`);
    await page.locator("[data-sell] li:visible").first().waitFor();
    assert.match(await page.locator('[data-sell-kind="electricity"] a').getAttribute("href"), new RegExp(`/${lang}/meter#topup`));
    await page.shot(`home-${lang}`);
    await fits(page);
  }
});

test("electricity: check the name, pay and get the token", opts, async () => {
  shopIs({ units: false, disco: true, bills: true });
  const page = await open("/bills");
  await page.getByLabel("Who supplies this meter?").selectOption("ikeja-electric");
  await page.getByLabel("Meter number").fill("1111111111111");
  await page.getByLabel("Email for the receipt").fill("ada@example.com");
  await page.getByLabel("Phone for alerts").fill("08030000000");
  await page.shot("electricity", true);
  await page.press1("Continue");
  await page.getByText("AD••• OK•••").waitFor();
  await page.shot("electricity-review");
  await fits(page);
  await page.press1("Pay ₦5,100");
  await page.payNow();
  await page.getByText("2636-2054-4059-8275-7802").waitFor();
  await page.shot("electricity-token");
  await fits(page);
});

test("airtime: a wrong number is caught, and a double tap buys once", opts, async () => {
  shopIs({ units: false, disco: true, bills: true });
  const page = await open("/bills#airtime");
  await page.press1("Continue");
  await page.getByText("Choose the network.").waitFor();
  await page.press1("MTN");
  await page.getByLabel("Phone number").fill("12345");
  await page.press1("₦500");
  await page.locator("#bl-email").fill("ada@example.com");
  await page.press1("Continue");
  await page.getByText(/Enter a Nigerian phone number/).waitFor();
  await page.getByLabel("Phone number").fill("+234 803 111 2222");
  await page.shot("airtime", true);
  await page.press1("Continue");
  await page.getByText("08031112222").waitFor();
  await page.shot("airtime-review");
  await fits(page);
  const before = Object.keys(world.transactions).length;
  await page.evaluate(() => { const b = document.querySelector('[data-bill-other] [type="submit"]'); b.click(); b.click(); });
  await page.payNow();
  assert.equal(Object.keys(world.transactions).length, before + 1);
  await page.getByText("Done. Your purchase is confirmed.").waitFor();
  await page.shot("airtime-done");
  await fits(page);
});

test("data: find a plan, go back without losing anything, and pay its price", opts, async () => {
  shopIs({ units: false, disco: true, bills: true });
  const page = await open("/bills#data");
  await page.press1("MTN");
  await page.getByLabel("Phone number").fill("08031112222");
  await page.locator("#bl-email").fill("ada@example.com");
  await page.press1("See plans and prices");
  await page.getByRole("button", { name: /1GB - 7 days/ }).waitFor();
  await page.shot("data-plans", true);
  await page.press1("Back");
  assert.equal(await page.getByLabel("Phone number").inputValue(), "08031112222");
  await page.press1("See plans and prices");
  await page.getByRole("button", { name: /1GB - 7 days/ }).click();
  await page.press1("Pay ₦600");
  await page.payNow();
  await page.getByText("Done. Your purchase is confirmed.").waitFor();
  await fits(page);
});

test("TV: renew the same package after seeing the name", opts, async () => {
  shopIs({ units: false, disco: true, bills: true });
  const page = await open("/bills#tv");
  await page.press1("DStv");
  await page.getByLabel("Smartcard or IUC number").fill("1212121212");
  await page.locator("#bl-email").fill("ada@example.com");
  await page.getByLabel("Your phone number").fill("08030000000");
  await page.press1("See plans and prices");
  await page.getByText("AD••• OK•••").waitFor();
  await page.shot("tv-plans", true);
  await page.getByRole("button", { name: /Keeps the same package/ }).click();
  await page.press1("Pay ₦6,100");
  await page.payNow();
  await page.getByText("Done. Your purchase is confirmed.").waitFor();
  await fits(page);
});

test("internet and exam PINs show the PIN on the page", opts, async () => {
  shopIs({ units: false, disco: true, bills: true });
  for (const [kind, service, plan, pin] of [["internet", "Spectranet", /Spectranet N1,000/, "08318586"], ["exam", "WAEC result checker", /WASSCE/, "098765432112"]]) {
    const page = await open(`/bills#${kind}`);
    await page.press1(service);
    if (kind === "internet") await page.getByLabel("Phone number").fill("08031112222");
    else await page.getByLabel("Your phone number").fill("08031112222");
    await page.locator("#bl-email").fill("ada@example.com");
    await page.press1("See plans and prices");
    await page.getByRole("button", { name: plan }).click();
    await page.getByRole("button", { name: /^Pay ₦/ }).click();
    await page.payNow();
    await page.getByText(pin, { exact: true }).waitFor();
    await fits(page);
  }
});

test("a token that never comes: the page says the refund waits for approval, then that it is on its way, then that it went", opts, async () => {
  shopIs({ units: false, disco: true, bills: true });
  const page = await open("/bills");
  await page.getByLabel("Who supplies this meter?").selectOption("ikeja-electric");
  await page.getByLabel("Meter number").fill("1111111111111");
  await page.getByLabel("Email for the receipt").fill("ada@example.com");
  await page.getByLabel("Phone for alerts").fill("08030000000");
  await page.press1("Continue");
  await page.getByText("AD••• OK•••").waitFor();
  world.vtpass.answer = "refused";
  await page.press1("Pay ₦5,100");
  await page.payNow();
  await page.getByText("Getting your token").waitFor();
  const reference = new URL(page.url()).searchParams.get("reference");
  const put = (state) => pg.query(`UPDATE orders SET metadata = jsonb_set(metadata, '{disco}', (metadata->'disco') || $2::jsonb) WHERE reference = $1`, [reference, JSON.stringify({ state, checkedAt: new Date().toISOString() })]);
  await put("refund-due");
  await page.reload();
  await page.getByText("Our team has to approve the refund first").waitFor();
  await page.shot("money-back");
  await fits(page);
  // The owner approves it on the staff page.
  process.env.ENA_ADMIN_PASSWORD = "unit";
  const desk = await open("/dashboard", { width: 1280, height: 800 });
  await desk.locator('input[type="password"]').fill("unit");
  await desk.keyboard.press("Enter");
  await desk.locator('[data-tab="discos"]').click();
  let question = "";
  desk.once("dialog", (d) => { question = d.message(); return d.dismiss(); });
  await desk.press1("Approve refund");
  assert.match(question, /₦5,100/);
  assert.equal(world.refunds.length, 0, "saying no sends nothing");
  await desk.shot("staff-approve-refund");
  desk.once("dialog", (d) => d.accept());
  await desk.press1("Approve refund");
  await desk.getByText("Approved. The money is going back").waitFor();
  await desk.getByText("Sending the money back", { exact: true }).waitFor();
  assert.deepEqual(world.refunds.map((r) => r.amount), [510000]);
  await page.reload();
  await page.getByText("you get the full amount back").waitFor();
  await fits(page);
  await put("refunded");
  await page.reload();
  await page.getByText("Money sent back").waitFor();
  world.vtpass.answer = "delivered";
});

test("the owner approves a wallet withdrawal on the staff page, and sees a frozen wallet", opts, async () => {
  shopIs({ disco: true, bills: true, accounts: true, wallet: true });
  process.env.ENA_ADMIN_PASSWORD = "unit";
  world.refunds = [];
  const { rows: [{ id: account }] } = await pg.query("INSERT INTO accounts (email) VALUES ('w<b>@example.com') RETURNING id");
  const put = async (ref, naira) => {
    const { rows: [o] } = await pg.query("INSERT INTO orders (reference, email, purpose, amount_kobo, provider, provider_ref, status, paid_at, metadata) VALUES ($1, 'w<b>@example.com', 'wallet-topup', $2, 'paystack', $3, 'paid', now(), $4) RETURNING id", [ref, naira * 100, String(naira), JSON.stringify({ buyer: String(account), live: true })]);
    await pg.query("INSERT INTO wallet_entries (account_id, live, kobo, kind, order_id, key) VALUES ($1, true, $2, 'topup', $3, $4)", [account, naira * 100, o.id, `topup/${ref}`]);
    return o.id;
  };
  const { askWithdrawal, freeze } = await import("../../../netlify/lib/ledger.mts");
  await askWithdrawal(account, [{ order: await put("WAL-DESK1", 7000), kobo: 500000 }]);
  const desk = await open("/dashboard", { width: 1280, height: 800 });
  await desk.locator('input[type="password"]').fill("unit");
  await desk.keyboard.press("Enter");
  await desk.locator('[data-tab="discos"]').click();
  await desk.getByText("Customers hold ₦2,000").waitFor();
  desk.once("dialog", (d) => d.dismiss());
  await desk.press1("Approve");
  assert.equal(world.refunds.length, 0, "saying no sends nothing");
  await desk.shot("wallet-staff");
  desk.once("dialog", (d) => d.accept());
  await desk.press1("Approve");
  await desk.getByText("Approved. Paystack has it.").waitFor();
  assert.deepEqual(world.refunds.map((r) => [r.transaction, r.amount]), [[7000, 500000]]);
  await pg.query(`UPDATE orders SET metadata = metadata || '{"disputed":true}' WHERE reference = 'WAL-DESK1'`);
  await freeze(account, true, "A payment into it is disputed: WAL-DESK1");
  await desk.reload();
  await desk.locator('[data-tab="discos"]').click();
  desk.once("dialog", (d) => d.accept());
  await desk.press1("Take ₦2,000 out");
  await desk.getByText(/withdrawal of this payment is open/).waitFor(); // its withdrawal is still on its way
  desk.once("dialog", (d) => d.accept());
  await desk.press1("Unfreeze");
  await desk.getByText("The wallet works again.").waitFor();
});
