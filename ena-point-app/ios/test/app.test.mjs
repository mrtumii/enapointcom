// Taps through the app like a customer, against the website's real functions. A stand-in for the
// iPhone bridge records what the app asks the phone to do. Set SHOTS=<folder> to save screenshots.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { seed, server, shopIs } from "./server.mjs";
import { world, pg } from "../../../test/support/setup.mjs";

let chromium;
try { ({ chromium } = createRequire(import.meta.url)("playwright")); } catch { /* not installed here */ }
const opts = { skip: !chromium && "Playwright isn't installed" };
const SHOTS = process.env.SHOTS;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

let browser, base;
test.before(async () => {
  if (!chromium) return;
  shopIs({}); await seed();
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}/`;
  browser = await chromium.launch();
});
test.after(async () => { await browser?.close(); server.close(); server.closeAllConnections(); });

const bridge = () => {
  const native = (window.__native = { opened: [], reminders: [], shared: [], offline: false, listeners: {} });
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => window.__platform ?? "ios", Plugins: {
    CapacitorHttp: { request: async ({ url, method, headers, data }) => {
      if (native.offline) throw new Error("offline");
      if (!url.startsWith("https://www.enapoint.com/")) throw new Error("wrong host " + url);
      const { pathname, search } = new URL(url);
      const r = await fetch(pathname + search, { method, headers, body: data && JSON.stringify(data) });
      const text = await r.text();
      let body = text; try { body = JSON.parse(text); } catch {}
      return { status: r.status, data: body };
    } },
    Browser: { open: async (o) => { native.opened.push(o.url); }, close: async () => { native.closed = true; }, removeAllListeners: async () => {}, addListener: (n, f) => { native.listeners[n] = f; } },
    Preferences: { get: async ({ key }) => ({ value: localStorage.getItem(key) }), set: async ({ key, value }) => localStorage.setItem(key, value), clear: async () => localStorage.clear() },
    Share: { share: async (o) => { native.shared.push(o.text); } },
    LocalNotifications: { requestPermissions: async () => ({ display: native.deny ? "denied" : "granted" }), schedule: async (o) => native.reminders.push(o), cancel: async () => {} },
    App: { addListener: (n, f) => { native.listeners[n] = f; }, minimizeApp: () => { native.away = true; } },
  } };
};
async function phone(size = { width: 440, height: 956 }, platform = "ios") {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: SHOTS ? 3 : 1, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/status of 4\d\d/.test(m.text())) page.errors.push(m.text()); });
  await page.addInitScript((p) => { window.__platform = p; }, platform);
  await page.addInitScript(bridge);
  await page.goto(base);
  page.shot = async (name) => { if (SHOTS) { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(300); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };
  page.tap1 = (name) => page.getByRole("button", { name }).first().click();
  return page;
}
const addMeter = async (page, number, label) => {
  await page.tap1("Add a meter");
  await page.getByLabel("Meter number").fill(number);
  await page.getByLabel(/Name it/).fill(label);
  await page.locator("form").getByRole("button", { name: "Add meter" }).click();
};
const noSideScroll = async (page) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the page scrolls sideways");
const paid = (ref) => { world.transactions[ref].status = "success"; };

const on = { units: true, disco: true, bills: true };

test("buying units: check the name, pay, wait, and see them reach the meter", opts, async () => {
  shopIs({ units: true });
  const page = await phone();
  await addMeter(page, "4512 8890 23", "Home");
  await addMeter(page, "4512889977", "Mum's house");
  await page.getByText("84.6").waitFor();
  await page.getByText(/Running low/).waitFor();
  await page.shot("1-meters");
  await page.tap1(/84\.6/);
  await page.tap1("Buy units for this meter");
  await page.getByRole("button", { name: /Home\s*ENA, meter ending 9023/ }).waitFor(); // home, set to this meter
  await page.tap1("Continue"); // the first time, the app still needs an email
  assert.equal(await page.getByLabel("Meter number").inputValue(), "4512 8890 23");
  await page.getByLabel("Email for the receipt").fill("buyer@example.com");
  await page.getByLabel("Phone").fill("08030000000");
  await page.shot("2-buy");
  await page.tap1("Continue");
  await page.getByText("You pay").waitFor();
  await page.getByText("Mu••• Be•••").waitFor();
  await page.shot("3-review");
  world.metersDown = false;
  const before = await pg.query("SELECT count(*)::int AS n FROM orders");
  await page.getByRole("button", { name: "Pay ₦5,000" }).dblclick(); // a double tap must make one order
  await page.getByText("Waiting for your payment").waitFor();
  const after = await pg.query("SELECT count(*)::int AS n FROM orders");
  assert.equal(after.rows[0].n - before.rows[0].n, 1);
  const [url] = await page.evaluate(() => window.__native.opened);
  assert.match(url, /^https:\/\/checkout\.paystack\.com\/ENA-/);
  const ref = url.split("/").pop();
  world.metersDown = true;
  paid(ref);
  await page.getByText("Paid. Waiting for your meter").waitFor({ timeout: 15000 });
  assert.equal(await page.evaluate(() => window.__native.closed), true);
  assert.equal(await page.getByRole("button", { name: "Open the payment page" }).count(), 0);
  world.metersDown = false;
  const { retryUnits } = await import("../../../netlify/lib/payments.mts");
  await retryUnits();
  await page.getByText("Your units were sent to your meter").waitFor({ timeout: 15000 });
  await page.shot("4-sent");
  assert.equal(world.credits[ref], 17.368);
  await page.tap1("Share");
  const [shared] = await page.evaluate(() => window.__native.shared);
  assert.match(shared, /Sent to your meter/);
  await page.tap1("Get help with this order");
  await page.getByLabel("What went wrong?").fill("The light is still off");
  await page.tap1("Send");
  await page.getByText(/^HELP-/).waitFor();
  await page.shot("5-help");
  await page.reload();
  await page.tap1("Orders");
  await page.getByText(/Sent to your meter/).waitFor(); // orders survive closing the app
  assert.deepEqual(page.errors, []);
});

test("while units are off, the app opens on the shop and never offers or promises units", opts, async () => {
  shopIs({ units: false });
  const page = await phone();
  await page.getByRole("heading", { name: "Power made where you use it" }).waitFor();
  assert.deepEqual(await page.locator("#tabs button").allTextContents(), ["Products", "Meters", "Orders", "Help"]);
  await page.shot("off-1-shop");
  await page.locator("#tabs").getByRole("button", { name: "Meters" }).click();
  assert.equal(await page.getByText(/Buy units|How much power/).count(), 0);
  await addMeter(page, "4512889023", "Home");
  await page.getByText("84.6").waitFor();
  assert.doesNotMatch(await page.locator("body").innerText(), /buy units|coming soon|top-up/i);
  await page.shot("off-2-meters");
  await page.tap1(/Home/);
  assert.equal(await page.getByText(/Buy units|How much power/).count(), 0);
  await page.getByRole("switch").click();
  await page.waitForFunction(() => window.__native.reminders.length === 1);
  assert.deepEqual(page.errors, []);
});

test("wrong meter, wrong amount and no signal are explained, and nothing is charged", opts, async () => {
  shopIs({ units: true });
  const page = await phone();
  const amount = page.getByLabel("Amount in naira");
  await amount.fill("");
  await page.tap1("Continue");
  await page.getByText(/Choose an amount/).waitFor();
  await amount.fill("50");
  await page.tap1("Continue");
  await page.getByLabel("Meter number").fill("99999999");
  await page.getByLabel("Email for the receipt").fill("buyer@example.com");
  await page.tap1("Continue");
  await page.getByText(/Enter an amount between/).waitFor();
  await page.tap1("Back");
  await amount.fill("7500.00"); // not 750,000
  await amount.blur();
  assert.equal(await amount.inputValue(), "7,500");
  await page.tap1("Continue");
  assert.equal(await page.getByLabel("Meter number").inputValue(), "9999 9999"); // what was typed is still there
  await page.tap1("Continue");
  await page.getByText(/couldn't find that meter/).waitFor();
  await page.getByLabel("Meter number").fill("4512889023");
  await page.evaluate(() => { window.__native.offline = true; });
  await page.tap1("Continue");
  await page.getByText(/can't reach Enapoint/).waitFor();
  await page.evaluate(() => { window.__native.offline = false; });
  await page.tap1("Continue");
  await page.getByRole("button", { name: "Pay ₦7,500" }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.__native.opened), []);
  assert.deepEqual(page.errors, []);
});

test("starting with no signal: a clear message and a way to try again", opts, async () => {
  const context = await browser.newContext({ viewport: { width: 375, height: 667 } });
  const page = await context.newPage();
  await page.addInitScript(bridge);
  await page.addInitScript(() => { window.__native.offline = true; });
  await page.goto(base);
  await page.getByText(/can't reach Enapoint/).waitFor();
  await page.evaluate(() => { window.__native.offline = false; });
  await page.getByRole("button", { name: "Try again" }).click();
  await page.getByText(/can't reach Enapoint/).waitFor({ state: "hidden" });
});

test("a Disco token is shown once it is delivered", opts, async () => {
  shopIs({ units: true, disco: true });
  const page = await phone();
  await page.tap1("Continue");
  await page.getByRole("radio", { name: "Abuja Electric (AEDC)" }).check();
  await page.getByLabel("Meter number").fill("1111111111111");
  await page.getByLabel("Email for the receipt").fill("buyer@example.com");
  await page.getByLabel("Phone").fill("08030000000");
  await page.getByText("This meter belongs to").waitFor(); // the name shows before they go on
  await page.shot("2b-disco");
  await page.tap1("Continue");
  await page.getByText("AD••• OK•••").waitFor();
  await page.tap1("Pay ₦5,100");
  await page.getByText("Waiting for your payment").waitFor();
  paid((await page.evaluate(() => window.__native.opened))[0].split("/").pop());
  await page.getByText("2636 2054 4059 8275 7802").waitFor({ timeout: 15000 });
  assert.deepEqual(page.errors, []);
});

test("products are adverts: sizes and prices show, questions reach us, and nothing can be bought", opts, async () => {
  for (const paystack of [true, false]) {
    shopIs({ ...on, paystack });
    const page = await phone();
    const checkouts = [];
    page.on("request", (q) => { if (q.url().includes("/api/shop/checkout")) checkouts.push(q.url()); });
    await page.tap1("Products");
    const chosen = (kwh) => page.getByRole("button", { name: `${kwh} kWh`, exact: true });
    assert.equal(await page.getByRole("group", { name: "Size in kWh" }).getByRole("button").count(), 10);
    await chosen("10").click();
    await page.getByText("₦2,700,000").waitFor();
    if (paystack) await page.shot("6-products");
    await page.tap1("See details");
    await page.getByRole("heading", { name: "ENA Lithium Battery 10 kWh" }).waitFor();
    await chosen("5").click(); // and it can still be changed on the product page
    await page.getByRole("heading", { name: "ENA Lithium Battery 5 kWh" }).waitFor();
    await page.getByText("₦1,450,000").waitFor();
    if (paystack) await page.shot("7-product");
    assert.equal(await page.getByRole("button", { name: /^Pay|Continue|One more/ }).count(), 0);
    await page.tap1("See it on enapoint.com");
    assert.deepEqual(await page.evaluate(() => window.__native.opened), ["https://www.enapoint.com/shop"]);
    await page.tap1("Ask us about it");
    assert.match(await page.getByLabel("Message").inputValue(), /ENA Lithium Battery 5 kWh/);
    assert.deepEqual(checkouts, []);
    assert.deepEqual(page.errors, []);
  }
});

test("someone who bought a battery in version 1.0 still finds the order and can get help", opts, async () => {
  shopIs(on);
  const page = await phone();
  await page.evaluate(() => localStorage.setItem("orders", JSON.stringify([{ ref: "SHOP-OLD1", title: "1 × ENA Lithium Battery 1 kWh", amount: 77000000, currency: "NGN", url: "https://checkout.paystack.com/x", at: Date.now(), tone: "ok", label: "Paid", heading: "Thank you for your order", text: "Our team will contact you with the delivery price and date.", poll: false, paid: true }])));
  await page.evaluate(() => localStorage.setItem("currency", JSON.stringify("USD")));
  await page.reload();
  await page.tap1("Orders");
  await page.tap1(/Lithium Battery 1 kWh/);
  await page.getByText("SHOP-OLD1").waitFor();
  assert.equal(await page.getByRole("button", { name: "Buy again" }).count(), 0);
  await page.tap1("Get help with this order");
  await page.getByLabel("What went wrong?").waitFor();
  assert.deepEqual(page.errors, []);
});

const lastRef = async (page) => (await page.evaluate(() => window.__native.opened)).at(-1).split("/").pop();
const boughtFields = () => { const { request_id, ...rest } = JSON.parse(world.calls.filter((c) => c.url.endsWith("/api/pay")).at(-1).body); return rest; };

test("home starts with the amount, and the next token needs only that", opts, async () => {
  shopIs(on);
  const page = await phone({ width: 360, height: 800 }, "android");
  await page.getByRole("heading", { name: "How much power do you need?" }).waitFor();
  assert.deepEqual(await page.locator("#tabs button").allTextContents(), ["Home", "Products", "Orders", "Help"]);
  assert.deepEqual(await page.locator(".tile").allTextContents(), ["Airtime", "Data", "TV", "Internet", "Exam PINs"]);
  await page.shot("home-1-first");
  await page.tap1("₦2,000");
  assert.equal(await page.getByLabel("Amount in naira").inputValue(), "2,000");
  await page.tap1("₦5,000");
  await page.tap1("Continue");
  await page.getByLabel("Meter number").fill("1111111111111");
  await page.tap1("Continue");
  await page.getByText(/Choose who supplies this meter/).waitFor(); // never guessed
  await page.tap1("See all"); // keeps what was typed
  assert.equal(await page.getByLabel("Meter number").inputValue(), "1111 1111 1111 1");
  assert.equal(await page.locator("[name=disco]").count(), 11); // ten companies (Aba and Kano are held back) and ENA's own meters
  await page.getByRole("radio", { name: "Ikeja Electric" }).check();
  await page.getByLabel(/Name it/).fill("Shop");
  await page.getByLabel("Email for the receipt").fill("buyer@example.com");
  await page.getByLabel("Phone").fill("08030000000");
  await page.tap1("Continue");
  await page.getByText("If no token was sold, you get a full refund.").waitFor();
  await page.shot("power-review");
  await page.tap1("Pay ₦5,100");
  await page.getByText("Waiting for your payment").waitFor();
  paid(await lastRef(page));
  await page.getByText("Your token is ready").waitFor({ timeout: 15000 });
  await page.shot("power-token");
  await page.reload();
  await page.getByRole("button", { name: /Shop\s*Ikeja Electric, meter ending 1111/ }).waitFor();
  await page.getByRole("button", { name: /Token ready/ }).waitFor();
  await page.shot("home-2-again");
  await page.tap1("Continue"); // one tap from opening the app to the price
  await page.getByRole("button", { name: "Pay ₦5,100" }).waitFor();
  await page.tap1("Back");
  await page.tap1(/meter ending 1111/); // and a second meter starts empty
  await page.tap1("Add another meter");
  assert.equal(await page.getByLabel("Meter number").inputValue(), "");
  assert.equal(await page.getByRole("radio", { checked: true, name: "Ikeja Electric" }).count(), 0);
  assert.deepEqual(page.errors, []);
});

test("a balance arriving while the amount is typed doesn't lose it", opts, async () => {
  shopIs(on);
  const page = await phone();
  await addMeter(page, "4512889023", "Home");
  await page.getByText("84.6").waitFor();
  await page.route("**/live", async (route) => { await new Promise((r) => setTimeout(r, 1200)); await route.continue(); });
  await page.reload();
  await page.getByText("Reading the meter…").waitFor();
  await page.getByLabel("Amount in naira").fill("");
  await page.getByLabel("Amount in naira").pressSequentially("12345");
  await page.getByText("84.6").waitFor();
  assert.equal(await page.getByLabel("Amount in naira").inputValue(), "12,345");
  assert.equal(await page.evaluate(() => document.activeElement.name), "amount");
  assert.deepEqual(page.errors, []);
});

/** Holds one kind of request until let go, as a slow network does. */
async function slow(page, path) {
  let open; const gate = new Promise((r) => { open = r; });
  await page.route(path, async (route) => { await gate; await route.continue(); });
  return () => open();
}
const known = { me: { email: "buyer@example.com", phone: "08030000000" }, places: [{ disco: "ikeja-electric", type: "prepaid", number: "1111111111111", label: "Mum" }, { disco: "abuja-electric", type: "prepaid", number: "1111111111111", label: "Shop" }] };
const returning = async (page, saved = known) => {
  await page.evaluate((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); }, saved);
  await page.reload();
  await page.getByLabel("Amount in naira").waitFor();
};

test("what is paid is what the page showed, whatever was tapped while the price loaded", opts, async () => {
  shopIs(on);
  const page = await phone();
  await returning(page);
  let letGo = await slow(page, "**/api/meters/check");
  await page.tap1("Continue");
  await page.tap1("₦20,000");
  letGo();
  await page.tap1("Pay ₦5,100");
  await page.getByText("Waiting for your payment").waitFor();
  assert.equal(world.transactions[await lastRef(page)].amount, 510000);
  await page.unroute("**/api/meters/check");
  // Going elsewhere: the price doesn't jump in, and the next meter isn't mixed up with it.
  await page.locator("#tabs").getByRole("button", { name: "Home" }).click();
  letGo = await slow(page, "**/api/meters/check");
  await page.tap1("Continue");
  await page.locator("#tabs").getByRole("button", { name: "Help" }).click();
  const answered = page.waitForResponse("**/api/meters/check");
  letGo(); await answered; await page.waitForTimeout(300);
  await page.getByText("Common questions").waitFor();
  assert.equal(await page.locator(".youpay").count(), 0);
  // Away and back, with that meter removed meanwhile.
  await page.locator("#tabs").getByRole("button", { name: "Home" }).click();
  await page.unroute("**/api/meters/check");
  letGo = await slow(page, "**/api/meters/check");
  await page.tap1("Continue");
  await page.tap1(/Mum/);
  await page.getByRole("button", { name: "Remove Mum" }).dblclick();
  await page.tap1("Back");
  const again = page.waitForResponse("**/api/meters/check");
  letGo(); await again; await page.waitForTimeout(300);
  await page.getByText("How much power do you need?").waitFor();
  assert.equal(await page.locator(".youpay").count(), 0);
  // Another exam chosen while the first one's prices load.
  await page.tap1("Exam PINs");
  await page.getByRole("radio", { name: "WAEC result checker" }).check();
  letGo = await slow(page, "**/api/bills/plans*");
  await page.tap1("See plans and prices");
  await page.getByRole("radio", { name: "JAMB" }).check();
  const prices = page.waitForResponse("**/api/bills/plans*");
  letGo(); await prices; await page.waitForTimeout(300);
  await page.getByLabel("JAMB profile code").waitFor();
  assert.equal(await page.locator(".plans").count(), 0);
  // The same for a bill.
  await page.locator("#tabs").getByRole("button", { name: "Home" }).click();
  await page.tap1("Airtime");
  await page.getByLabel("Phone number").fill("08031112222");
  await page.getByRole("radio", { name: "₦500" }).check();
  letGo = await slow(page, "**/api/bills/check");
  await page.tap1("Continue");
  await page.getByRole("radio", { name: "₦5,000" }).check();
  letGo();
  await page.tap1("Pay ₦500");
  await page.getByText("Waiting for your payment").waitFor();
  assert.equal(world.transactions[await lastRef(page)].amount, 50000);
  assert.deepEqual(page.errors, []);
});

test("5000.00 typed key by key is five thousand", opts, async () => {
  shopIs(on);
  const page = await phone();
  const amount = page.getByLabel("Amount in naira");
  await amount.fill("");
  await amount.pressSequentially("5000.00");
  assert.equal(await amount.inputValue(), "5,000.00");
  await amount.blur();
  assert.equal(await amount.inputValue(), "5,000");
  await amount.fill("7500");
  await amount.evaluate((e) => e.setSelectionRange(1, 1)); // after the 7
  await amount.press("2");
  assert.equal(await amount.inputValue(), "72,500");
  assert.equal(await amount.evaluate((e) => e.selectionStart), 2);
  await amount.fill("7500");
  await amount.evaluate((e) => e.setSelectionRange(0, 1));
  await amount.press("Backspace"); await amount.press("8");
  assert.equal(await amount.inputValue(), "8,500");
  assert.deepEqual(page.errors, []);
});

test("the app opens on the meter paid for last, and a removed meter stays away", opts, async () => {
  shopIs(on);
  const page = await phone();
  await returning(page);
  await page.tap1(/Mum/);
  await page.tap1(/^AE\s*Shop|^Shop/);
  await page.tap1("Continue");
  await page.tap1("Pay ₦5,100");
  await page.getByText("Waiting for your payment").waitFor();
  paid(await lastRef(page));
  await page.getByText("Your token is ready").waitFor({ timeout: 15000 });
  await page.reload();
  await page.getByRole("button", { name: /Shop\s*Abuja Electric/ }).click();
  await page.shot("which-meter");
  await page.getByRole("button", { name: "Remove Shop" }).dblclick();
  assert.equal(await page.getByRole("button", { name: /Mum\s*Ikeja Electric/ }).count(), 1); // one, not two
  assert.equal(await page.getByText(/Abuja Electric/).count(), 0); // though it was paid for
  await page.reload();
  await page.getByRole("button", { name: /Mum\s*Ikeja Electric/ }).waitFor();
  await page.tap1("Orders"); await page.tap1(/Abuja Electric/); await page.tap1("Buy again");
  await page.getByRole("button", { name: /Abuja Electric/ }).first().waitFor(); // asked for by name, so it is back
  assert.deepEqual(page.errors, []);
});

test("an ENA meter removed and added again can be paid for", opts, async () => {
  shopIs(on);
  const page = await phone();
  await addMeter(page, "4512889023", "Home");
  await page.tap1(/84\.6/);
  await page.tap1("Remove this meter from the phone");
  await page.getByText("Add your meter").waitFor();
  await addMeter(page, "4512889023", "Home");
  await page.getByRole("button", { name: /Home\s*ENA, meter ending 9023/ }).waitFor();
  assert.deepEqual(page.errors, []);
});

test("a balance arriving during the price check doesn't hide the answer", opts, async () => {
  shopIs(on);
  const page = await phone();
  await page.evaluate(() => localStorage.setItem("meters", JSON.stringify([{ number: "4512889023", label: "Home", id: 1 }])));
  await returning(page);
  await page.getByText("84.6").waitFor();
  const balance = await slow(page, "**/live"), price = await slow(page, "**/api/meters/check");
  await page.reload();
  await page.getByText("Reading the meter…").waitFor();
  await page.tap1("Continue");
  balance();
  await page.getByText("84.6").waitFor();
  assert.equal(await page.getByRole("button", { name: "One moment…" }).isDisabled(), true);
  await page.evaluate(() => { window.__native.listeners.appStateChange?.({ isActive: true }); window.__native.listeners.resume?.(); });
  await page.evaluate(() => { window.__native.offline = true; });
  await page.unroute("**/api/meters/check"); price();
  await page.getByRole("button", { name: "Pay ₦5,100" }).waitFor();
  await page.tap1("Back");
  await page.tap1("Continue");
  await page.locator("form").getByText(/can't reach Enapoint/).waitFor();
  assert.deepEqual(page.errors, []);
});

test("airtime: the network is guessed from the number and can be changed, and a double tap sends once", opts, async () => {
  shopIs(on);
  const page = await phone({ width: 360, height: 800 }, "android");
  await page.tap1("Airtime");
  await page.getByLabel("Phone number").fill("12345");
  await page.getByLabel("Email for the receipt").fill("buyer@example.com");
  await page.getByRole("radio", { name: "MTN" }).check();
  await page.tap1("Continue");
  await page.getByText(/Nigerian phone number/).waitFor();
  await page.getByLabel("Phone number").fill("0805 111 2222");
  assert.equal(await page.getByRole("radio", { name: "Glo" }).isChecked(), true);
  await page.getByRole("radio", { name: "Airtel" }).check(); // a ported number
  await page.getByRole("radio", { name: "₦500" }).check();
  await page.shot("airtime-1");
  await page.tap1("Continue");
  await page.getByText("08051112222").waitFor();
  await page.shot("airtime-2");
  const sold = () => world.calls.filter((c) => c.url.endsWith("/api/pay")).length, before = sold();
  const orders = async () => (await pg.query("SELECT count(*)::int AS n FROM orders")).rows[0].n, had = await orders();
  await page.getByRole("button", { name: "Pay ₦500" }).dblclick();
  await page.getByText("Waiting for your payment").waitFor();
  assert.equal(await orders(), had + 1);
  paid(await lastRef(page));
  await page.getByText("Airtime sent", { exact: true }).first().waitFor({ timeout: 15000 });
  assert.equal(sold(), before + 1);
  assert.deepEqual(boughtFields(), { serviceID: "airtel", amount: 500, phone: "08051112222" });
  await page.shot("airtime-3");
  assert.deepEqual(page.errors, []);
});

test("data: plans by how long they last, at the server's price, and last time's plan first", opts, async () => {
  shopIs(on);
  const page = await phone({ width: 360, height: 800 }, "android");
  for (const again of [false, true]) {
    await page.locator("#tabs").getByRole("button", { name: "Home" }).click();
    if (again) await page.locator("[data-act^=again]").click();
    else {
      await page.tap1("Data");
      await page.getByLabel("Phone number").fill("08031112222");
      await page.getByLabel("Email for the receipt").fill("buyer@example.com");
    }
    await page.tap1("See plans and prices");
    await page.getByRole("heading", { name: "MTN data plans" }).waitFor();
    if (again) { await page.getByText("Last time").waitFor(); break; }
    assert.equal(await page.locator(".plans .item").count(), 9);
    await page.tap1("Weekly");
    assert.equal(await page.locator(".plans .item").count(), 2);
    await page.shot("data-plans");
    await page.tap1(/1GB - 7 days/);
    await page.tap1("Pay ₦600");
    await page.getByText("Waiting for your payment").waitFor();
    paid(await lastRef(page));
    await page.getByText("Data sent", { exact: true }).first().waitFor({ timeout: 15000 });
    assert.equal(boughtFields().variation_code, "mtn-1gb-600");
  }
  assert.deepEqual(page.errors, []);
});

test("TV: the decoder's name and renewal price, and no signal is explained", opts, async () => {
  shopIs(on);
  const page = await phone({ width: 360, height: 800 }, "android");
  await page.tap1("TV");
  await page.getByRole("radio", { name: "DStv" }).check();
  await page.getByLabel("Smartcard or IUC number").fill("9999999999");
  await page.getByLabel("Email for the receipt").fill("buyer@example.com");
  await page.getByLabel("Your phone number").fill("08030000000");
  await page.tap1("See plans and prices");
  await page.getByText(/no decoder with that number/).waitFor();
  await page.getByLabel("Smartcard or IUC number").fill("1212121212");
  await page.tap1("See plans and prices");
  await page.getByText("AD••• OK•••").waitFor();
  await page.shot("tv-plans");
  await page.evaluate(() => { window.__native.offline = true; });
  await page.tap1(/Keeps the same package/);
  await page.getByText(/can't reach Enapoint/).waitFor();
  await page.evaluate(() => { window.__native.offline = false; });
  await page.tap1(/Keeps the same package/);
  await page.shot("tv-review");
  await page.tap1("Pay ₦6,100");
  await page.getByText("Waiting for your payment").waitFor();
  paid(await lastRef(page));
  await page.getByText("Your TV is paid").waitFor({ timeout: 15000 });
  assert.equal(boughtFields().subscription_type, "renew");
  assert.deepEqual(page.errors, []);
});

test("exam PINs: each asks for the right number, and the PIN stays in the order", opts, async () => {
  shopIs(on);
  const page = await phone({ width: 360, height: 800 }, "android");
  await page.tap1("Exam PINs");
  await page.getByRole("radio", { name: "JAMB" }).check();
  await page.getByLabel("JAMB profile code").waitFor();
  await page.getByRole("radio", { name: "WAEC result checker" }).check();
  assert.equal(await page.getByLabel("JAMB profile code").count(), 0);
  await page.getByLabel("Email for the receipt").fill("buyer@example.com");
  await page.getByLabel("Your phone number").fill("08030000000");
  await page.tap1("See plans and prices");
  await page.tap1(/WASSCE/);
  await page.tap1("Pay ₦1,000");
  await page.getByText("Waiting for your payment").waitFor();
  paid(await lastRef(page));
  await page.getByText("098765432112").waitFor({ timeout: 15000 });
  await page.shot("exam-pin");
  await page.reload();
  await page.tap1("Orders");
  await page.tap1(/WAEC result checker PIN/);
  await page.getByText("098765432112").waitFor();
  await page.tap1("Home"); await page.tap1("Internet");
  await page.getByRole("radio", { name: "Smile" }).check();
  await page.getByLabel("Smile email or account number").waitFor();
  assert.deepEqual(page.errors, []);
});

test("only what is on sale shows: bills without electricity, and electricity without bills", opts, async () => {
  shopIs({ units: false, bills: true });
  let page = await phone();
  await page.tap1("Airtime");
  await page.tap1("Back");
  assert.equal(await page.getByLabel("Amount in naira").count(), 0);
  shopIs({ units: false, disco: true });
  page = await phone();
  await page.getByLabel("Amount in naira").waitFor();
  assert.equal(await page.locator(".tile").count(), 0);
});

test("the version that sells is 1.1 or later, and a version that may not sell never does", opts, async () => {
  assert.match(fs.readFileSync(new URL("../web/js/version.js", import.meta.url), "utf8"), /SELLS_UNITS = true/); // change on purpose, with a new version
  assert.match(fs.readFileSync(new URL("../ios/App/App.xcodeproj/project.pbxproj", import.meta.url), "utf8"), /MARKETING_VERSION = 1\.[1-9]/);
  shopIs({ units: true, disco: true, bills: true, app: false });
  const page = await phone();
  await page.getByRole("heading", { name: "Power made where you use it" }).waitFor();
  await page.locator("#tabs").getByRole("button", { name: "Meters" }).click();
  assert.equal(await page.getByRole("button", { name: /Continue|Airtime|TV/ }).count(), 0);
  assert.deepEqual(page.errors, []);
});

test("registering a meter, writing to us, and clearing the phone", opts, async () => {
  shopIs({ units: false });
  const page = await phone();
  await page.locator("#tabs").getByRole("button", { name: "Meters" }).click();
  await page.tap1(/Register a new ENA meter/);
  for (const [k, v] of [["Meter number", "700800900"], ["Name on the meter account", "Ada <b>Okafor</b>"], ["Email", "ada@example.com"], ["Phone", "08030000000"]]) await page.getByLabel(k, { exact: true }).fill(v);
  await page.locator("form").getByRole("button", { name: "Register meter" }).click();
  await page.getByText("Meter registered").first().waitFor();
  await page.tap1("Done");
  await page.getByText("7008 0090 0").waitFor();
  await page.tap1("Help");
  await page.tap1(/Write to us/);
  assert.equal(await page.getByLabel("Your name").inputValue(), "Ada <b>Okafor</b>");
  await page.getByLabel("Message").fill("Hello");
  await page.tap1("Send");
  await page.getByText(/reply within one working day/i).waitFor();
  await page.tap1("Help");
  await page.tap1(/Clear everything/);
  await page.tap1(/Tap again/);
  await page.locator("#tabs").getByRole("button", { name: "Meters" }).click();
  await page.getByText("See what's left before it runs out").waitFor();
  assert.equal(await page.evaluate(() => localStorage.length), 0);
  assert.deepEqual(page.errors, []);
});

test("no screen scrolls sideways on the smallest iPhone, and every control is easy to tap", opts, async () => {
  shopIs(on);
  const page = await phone({ width: 320, height: 568 });
  await addMeter(page, "45128890230000000000", "A very long name for a meter 12");
  const small = () => page.evaluate(() => [...document.querySelectorAll("button, a, input, select, summary")]
    .filter((e) => e.offsetParent && !e.matches(".inline, [type=radio], [type=checkbox]") && e.getBoundingClientRect().height < 44).map((e) => e.textContent || e.name));
  const check = async () => { await noSideScroll(page); assert.deepEqual(await small(), []); };
  await check();
  await page.tap1("Continue"); await check();
  for (const t of ["Airtime", "Data", "TV", "Internet", "Exam PINs"]) { await page.locator("#tabs").getByRole("button", { name: "Home" }).click(); await page.tap1(t); await check(); }
  await page.locator("#tabs").getByRole("button", { name: "Home" }).click(); await page.tap1("Data");
  await page.getByLabel("Phone number").fill("08031112222"); await page.getByLabel("Email for the receipt").fill("a@b.co");
  await page.tap1("See plans and prices"); await page.locator(".plans").waitFor(); await check();
  await page.tap1(/1GB - 7 days/); await page.getByText("You pay").waitFor(); await check(); await page.tap1("Back");
  for (const t of ["Products", "Orders", "Help"]) { await page.locator("#tabs").getByRole("button", { name: t }).click(); await check(); }
  await page.locator("#tabs").getByRole("button", { name: "Products" }).click();
  await page.getByText("ENA Lithium Battery 1 kWh").click(); await check();
});

test("Android: the phone's back button, the keyboard and the wording", opts, async () => {
  shopIs({ units: false });
  const page = await phone({ width: 360, height: 800 }, "android");
  const pressBack = () => page.evaluate(() => window.__native.listeners.backButton());
  const away = () => page.evaluate(() => Boolean(window.__native.away));
  await page.getByRole("heading", { name: "Power made where you use it" }).waitFor();
  await page.locator("#tabs").getByRole("button", { name: "Help" }).click();
  await page.tap1(/Write to us/);
  await page.setViewportSize({ width: 360, height: 480 }); // the keyboard opens
  await page.locator("#tabs").waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.locator("#tabs").waitFor({ state: "visible" });
  await page.getByLabel("Your name").fill("Ada"); await page.getByLabel("Email").fill("ada@example.com"); await page.getByLabel("Message").fill("Hello");
  const [sent] = await Promise.all([page.waitForRequest(/\/api\/contact/), page.tap1("Send")]);
  assert.match(sent.postDataJSON().message, /ENA Point Android app/);
  await page.getByText("Message sent").waitFor();
  await pressBack(); await pressBack(); // the message, then Help
  await page.getByText("Common questions").waitFor();
  assert.equal(await away(), false);
  await pressBack();
  await page.getByRole("heading", { name: "Power made where you use it" }).waitFor(); // the first tab
  assert.equal(await away(), false);
  await pressBack();
  assert.equal(await away(), true); // only then does the app step aside
  await page.locator("#tabs").getByRole("button", { name: "Meters" }).click();
  await addMeter(page, "4512889023", "Home");
  await page.tap1(/Home/);
  await page.evaluate(() => { window.__native.deny = true; });
  await page.getByRole("switch").click();
  await page.getByText("Turn them on in the phone's Settings.").waitFor();
  assert.deepEqual(page.errors, []);
});

test("iPhone: the tabs stay put when the page changes height", opts, async () => {
  shopIs({ units: false });
  const page = await phone();
  await page.setViewportSize({ width: 440, height: 500 });
  await page.waitForTimeout(200);
  assert.equal(await page.locator("#tabs").isVisible(), true);
});

test("opened without internet, the app finds the shop by itself once the phone is online", opts, async () => {
  shopIs(on);
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.addInitScript(bridge);
  await page.addInitScript(() => { window.__native.offline = true; });
  await page.goto(base);
  await page.getByText(/We can't reach Enapoint/).waitFor();
  await page.evaluate(() => { window.__native.offline = false; });
  await page.getByRole("heading", { name: "How much power do you need?" }).waitFor({ timeout: 8000 });
  assert.equal(await page.getByText(/We can't reach Enapoint/).count(), 0);
});

/* ---------------------------------------------------------------- the optional account */
const HELD = "26362054405982757802";
const mail = () => /^\d{6}/.exec(world.emails.at(-1).subject)[0];
const codesAgain = () => pg.query("UPDATE account_codes SET minute = -id, created_at = now() - interval '2 hours'");
const help = (page) => page.locator("#tabs").getByRole("button", { name: "Help" }).click();
const typeCode = async (page, email) => {
  await page.getByLabel("Email").fill(email);
  await page.tap1("Email me a code");
  await page.getByLabel("6-digit code").fill(mail());
};
async function signIn(page, email) {
  await codesAgain();
  await help(page);
  await page.tap1("Sign in or make an account");
  await typeCode(page, email);
  await page.locator("form").getByRole("button", { name: "Sign in" }).click();
  await page.locator("form").waitFor({ state: "detached" });
}
const bought = (ref, email) => pg.query(`INSERT INTO orders (reference, email, phone, meter_number, purpose, amount_kobo, service_charge_kobo, provider, status, paid_at, metadata)
  VALUES ($1, $2, '0803', '1111111111111', 'disco-token', 510000, 10000, 'paystack', 'paid', now(), $3)`, [ref, email, JSON.stringify({ disco: { id: "ikeja-electric", name: "Ikeja Electric", type: "prepaid", holder: "AD••", state: "delivered", token: HELD, units: "13.3" } })]);
const savedIn = async (email) => (await pg.query("SELECT saved FROM accounts WHERE email = $1", [email])).rows[0]?.saved;
const until = async (check) => { for (let i = 0; i < 100; i++) { if (await check()) return; await new Promise((r) => setTimeout(r, 100)); } assert.fail("it never happened"); };

test("an account brings meters and past tokens to another phone, and keeps both phones in step", opts, async () => {
  shopIs({ ...on, accounts: true });
  await bought("ENA-PHONETEST1", "Two@example.com");
  const one = await phone({ width: 360, height: 800 }), two = await phone({ width: 360, height: 800 });
  await addMeter(one, "4512889023", "Home");
  await help(one);
  await one.shot("account-1-help");
  await one.tap1("Sign in or make an account");
  await one.shot("account-2-email");
  await codesAgain();
  await typeCode(one, "two@example.com");
  await one.shot("account-3-code");
  await noSideScroll(one);
  await one.locator("form").getByRole("button", { name: "Sign in" }).click();
  await one.getByRole("button", { name: /Ikeja Electric units.*Token ready/ }).click();
  await one.getByText("2636 2054 4059 8275 7802").waitFor();
  await one.shot("account-4-token");
  await until(async () => (await savedIn("two@example.com"))?.meters?.length === 1);

  await addMeter(two, "4512889977", "Mum's house");
  await signIn(two, "two@example.com");
  await two.locator("#tabs").getByRole("button", { name: "Home" }).click();
  await two.getByRole("button", { name: /^Home 4512/ }).waitFor();
  await two.getByRole("button", { name: /^Mum's house 4512/ }).waitFor();
  await until(async () => (await savedIn("two@example.com"))?.meters?.length === 2);

  await two.getByRole("button", { name: /^Home 4512/ }).click(); // removed on one phone, gone from the other
  await two.tap1("Remove this meter"); await two.tap1(/Tap again to remove it/);
  await until(async () => (await savedIn("two@example.com"))?.meters?.length === 1);
  await one.reload();
  await one.getByRole("button", { name: /^Mum's house 4512/ }).waitFor();
  assert.equal(await one.getByRole("button", { name: /^Home 4512/ }).count(), 0);
  // Both change something at once: phone one is still showing an old list when it saves.
  await two.locator("#tabs").getByRole("button", { name: "Home" }).click();
  await addMeter(two, "451288900001", "Two's shop");
  await until(async () => (await savedIn("two@example.com")).meters.length === 2);
  await addMeter(one, "451288900002", "One's shop");
  await until(async () => (await savedIn("two@example.com")).meters.length === 3);
  await one.getByRole("button", { name: /^Two's shop 4512/ }).waitFor();
  assert.deepEqual([...one.errors, ...two.errors], []);
});

test("a meter added without internet reaches the account later and isn't lost", opts, async () => {
  shopIs({ ...on, accounts: true });
  const page = await phone();
  await signIn(page, "offline@example.com");
  await page.getByText("offline@example.com").waitFor();
  await page.shot("account-5-account");
  await page.evaluate(() => { window.__native.offline = true; });
  await page.locator("#tabs").getByRole("button", { name: "Home" }).click();
  await addMeter(page, "4512889023", "Shop");
  await page.waitForTimeout(2000);
  await help(page);
  await page.tap1("Your account");
  await page.tap1("Sign out"); await page.tap1(/Tap again/);
  await page.getByText(/We can't reach Enapoint/).waitFor(); // signing out now would lose the meter
  await page.reload(); // online again
  await page.getByRole("button", { name: /^Shop 4512/ }).waitFor();
  await until(async () => (await savedIn("offline@example.com"))?.meters?.length === 1);
  assert.deepEqual(page.errors, []);
});

test("signing out clears the phone, and the next person sees nothing of the last one", opts, async () => {
  shopIs({ ...on, accounts: true });
  await bought("ENA-PHONETEST2", "first@example.com");
  const page = await phone();
  await addMeter(page, "4512889023", "Private");
  await signIn(page, "first@example.com");
  await page.getByRole("button", { name: /Ikeja Electric units/ }).waitFor();
  await help(page);
  await page.tap1("Your account"); await page.tap1("Sign out"); await page.tap1(/Tap again/);
  await page.getByText("Sign in or make an account").waitFor();
  assert.deepEqual((await savedIn("first@example.com")).meters, [{ label: "Private", number: "4512889023" }]);
  await signIn(page, "second@example.com");
  await page.getByText("second@example.com").waitFor();
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(localStorage)), /4512889023|ENA-PHONETEST2/);
  assert.deepEqual(await savedIn("second@example.com").then((s) => s.meters ?? []), []);
  await page.getByText("second@example.com").waitFor();
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(localStorage)), /first@example/); // or their token would go to the first person
  // The same when the first person's sign-in ran out instead: only their email is left on the phone.
  await page.locator("#tabs").getByRole("button", { name: "Home" }).click();
  await addMeter(page, "4512889977", "Second's");
  await until(async () => (await savedIn("second@example.com"))?.meters?.length === 1);
  await pg.query("UPDATE account_sessions SET expires_at = now()");
  await page.reload();
  await help(page);
  await page.getByText("Sign in or make an account").waitFor();
  await page.locator("#tabs").getByRole("button", { name: "Home" }).click();
  await addMeter(page, "451288900003", "Added alone");
  await signIn(page, "third@example.com");
  await page.getByText("third@example.com").waitFor();
  await page.waitForTimeout(500);
  assert.deepEqual(((await savedIn("third@example.com")).meters ?? []).map((m) => m.label), ["Added alone"]); // no account held it, so it stays
  assert.deepEqual(page.errors, []);
});

test("an account is deleted from the app with its own code", opts, async () => {
  shopIs({ ...on, accounts: true });
  const page = await phone({ width: 360, height: 800 });
  await signIn(page, "bye@example.com");
  await codesAgain();
  await page.tap1("Delete my account");
  await page.shot("account-6-delete");
  await page.tap1("Email me a code");
  await page.getByLabel("6-digit code").fill("12");
  await page.tap1("Delete my account");
  await page.getByText("The code has 6 digits.").waitFor();
  await page.tap1("Send another code"); // too soon: the code already sent still works
  await page.tap1("Email me a code");
  await page.getByText(/We can't send another code just yet/).waitFor();
  await page.getByLabel("6-digit code").fill(mail());
  await page.tap1("Delete my account");
  await page.getByText("Your account is deleted").waitFor();
  assert.equal(await savedIn("bye@example.com"), undefined);
  await page.reload();
  await help(page);
  await page.getByText("Sign in or make an account").waitFor();
  assert.deepEqual(page.errors, []);
});

test("meters from another phone never change which one is about to be paid for", opts, async () => {
  shopIs({ ...on, accounts: true });
  const page = await phone();
  await addMeter(page, "4512889023", "Home");
  await signIn(page, "pin@example.com");
  await until(async () => (await savedIn("pin@example.com"))?.meters?.length === 1);
  await page.locator("#tabs").getByRole("button", { name: "Home" }).click();
  const box = page.getByLabel("Amount in naira");
  await box.click(); // the page isn't drawn again while they type
  const other = [{ disco: "", type: "prepaid", number: "4512889977", label: "Mum's house" }];
  await pg.query("UPDATE accounts SET version = version + 1, saved = jsonb_set(saved, '{places}', $1) WHERE email = 'pin@example.com'", [JSON.stringify(other)]);
  await page.evaluate(() => window.__native.listeners.appStateChange({ isActive: true }));
  await until(() => page.evaluate(() => localStorage.getItem("places")?.includes("4512889977")));
  await page.tap1("Continue");
  if (await page.getByLabel("Meter number").count()) assert.equal(await page.getByLabel("Meter number").inputValue(), "4512 8890 23");
  else await page.getByText("ENA, 4512 8890 23").waitFor();
  assert.deepEqual(page.errors, []);
});

test("buying again from an account order goes to that order's meter, never to another one", opts, async () => {
  shopIs({ ...on, accounts: true });
  await bought("ENA-PHONETEST3", "again@example.com");
  const page = await phone();
  await addMeter(page, "4512889023", "Home");
  await signIn(page, "again@example.com");
  await page.getByRole("button", { name: /Ikeja Electric units/ }).first().click();
  await page.tap1("Buy again");
  assert.equal(await page.getByLabel("Meter number").inputValue(), "1111 1111 1111 1");
  assert.ok(await page.getByRole("radio", { name: "Ikeja Electric" }).isChecked());
  await page.getByRole("button", { name: "Continue with ₦5,000" }).waitFor();
});

test("an account deleted and made again keeps this phone's meters, but another person doesn't get them", opts, async () => {
  shopIs({ ...on, accounts: true });
  await bought("ENA-PHONETEST4", "redo@example.com");
  const page = await phone();
  await addMeter(page, "4512889023", "Home");
  await signIn(page, "redo@example.com");
  await until(async () => (await savedIn("redo@example.com"))?.meters?.length === 1);
  await pg.query("DELETE FROM accounts WHERE email = 'redo@example.com'"); // on the website, or from another phone
  await page.reload();
  await help(page);
  await page.getByText("Sign in or make an account").waitFor();
  await signIn(page, "redo@example.com");
  await until(async () => (await savedIn("redo@example.com"))?.meters?.length === 1);
  await help(page); // now deleted in the app
  await page.tap1("Your account"); await page.tap1("Delete my account");
  await codesAgain();
  await page.tap1("Email me a code");
  await page.getByLabel("6-digit code").fill(mail());
  await page.tap1("Delete my account");
  await page.getByText("Your account is deleted").waitFor();
  await signIn(page, "other@example.com");
  await page.getByText("other@example.com").waitFor();
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(localStorage)), /4512889023|ENA-PHONETEST4/);
  assert.deepEqual((await savedIn("other@example.com")).meters ?? [], []);
});

test("a payment still on its way leaves the phone with the person who started it", opts, async () => {
  shopIs({ ...on, accounts: true });
  const page = await phone();
  await addMeter(page, "4512889023", "Home");
  await signIn(page, "started@example.com");
  await page.locator("#tabs").getByRole("button", { name: "Home" }).click();
  await page.tap1("Continue");
  await page.getByRole("button", { name: "Pay ₦5,000" }).click();
  await page.getByText("Waiting for your payment").waitFor();
  const [{ ref }] = JSON.parse(await page.evaluate(() => localStorage.getItem("orders")));
  await help(page);
  await page.tap1("Your account"); await page.tap1("Sign out"); await page.tap1(/Tap again/);
  await page.getByText("Common questions").waitFor();
  assert.ok(!(await page.evaluate(() => JSON.stringify(localStorage))).includes(ref));
  paid(ref);
  await (await import("../../../netlify/lib/fulfil.mts")).fulfilPaystack((await pg.query("SELECT * FROM orders WHERE reference = $1", [ref])).rows[0], world.transactions[ref], "test");
  await signIn(page, "started@example.com");
  await page.getByRole("button", { name: /ENA units/ }).first().waitFor(); // and it is in their account
  assert.deepEqual(page.errors, []);
});

test("with accounts switched off again, someone signed in can still sign out", opts, async () => {
  shopIs({ ...on, accounts: true });
  const page = await phone();
  await signIn(page, "stuck@example.com");
  await page.getByText("stuck@example.com").waitFor();
  shopIs(on);
  await page.locator("#tabs").getByRole("button", { name: "Home" }).click();
  await addMeter(page, "4512889023", "Home");
  await page.tap1("Continue");
  await page.getByRole("button", { name: "Pay ₦5,000" }).click();
  await page.getByText("Waiting for your payment").waitFor();
  await help(page); await page.tap1("Your account");
  await page.tap1("Sign out"); await page.tap1(/Tap again/);
  await page.getByText("Common questions").waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("account")), "{}");
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem("orders"))).length, 1); // the account couldn't take it, so the phone keeps it
});

test("with accounts off the app never mentions signing in", opts, async () => {
  shopIs(on);
  const page = await phone();
  await help(page);
  assert.doesNotMatch(await page.locator("#view").innerText(), /sign in|make an account/i);
  await page.locator("#tabs").getByRole("button", { name: "Orders" }).click();
  assert.doesNotMatch(await page.locator("#view").innerText(), /sign in/i);
});

/* ---------------------------------------------------------------- Refer & Earn */
const nothingBought = () => pg.query("DELETE FROM orders WHERE purpose IN ('disco-token', 'bill')").then(() => pg.query("DELETE FROM saving_pages"));
const invited = async (email) => {
  const { openSession } = await import("../../../netlify/lib/account.mts");
  await openSession(email);
  await pg.query("UPDATE accounts SET invite_code = $1 WHERE email = $2", ["ADA2345", email]);
};
/** From the home page to the price of a token for the test meter. */
async function toPrice(page, email = "friend@example.com") {
  await page.locator("#tabs").getByRole("button", { name: "Home" }).click();
  await page.tap1(/Add your meter/);
  await page.locator('label:has-text("Abuja")').click();
  await page.getByLabel("Meter number").fill("1111111111111");
  await page.getByLabel("Email for the receipt").fill(email);
  await page.getByLabel("Phone", { exact: true }).fill("08031112223");
  await page.tap1(/Continue/);
  await page.getByRole("heading", { name: /You pay/ }).waitFor();
}

test("a friend types an invite code before paying and pays ₦100 less", opts, async () => {
  shopIs({ ...on, accounts: true, invites: true });
  await nothingBought(); await invited("inviter@example.com");
  const page = await phone({ width: 360, height: 800 });
  await toPrice(page);
  const before = Number((await page.getByRole("button", { name: /^Pay ₦/ }).innerText()).replace(/\D/g, ""));
  await page.shot("invite-1-before");
  await page.tap1("Have an invite code?");
  await page.getByLabel("Invite code").fill("WRONG22");
  await page.tap1("Use the code");
  await page.getByText(/We don't know that code/).waitFor();
  await page.getByLabel("Invite code").fill("ada 2345");
  await page.shot("invite-2-code");
  await page.tap1("Use the code");
  await page.getByText("First purchase discount").waitFor();
  await page.shot("invite-3-after");
  await noSideScroll(page);
  assert.equal(await page.getByText("Have an invite code?").count(), 0);
  await page.tap1(`Pay ₦${(before - 100).toLocaleString("en-NG")}`);
  await page.getByText("Waiting for your payment").waitFor();
  const ref = await lastRef(page);
  assert.equal(world.transactions[ref].amount, (before - 100) * 100);
  paid(ref);
  await page.getByText("Your token is ready").waitFor({ timeout: 15000 });
  // A customer now: the code isn't offered or sent again.
  await page.locator("#tabs").getByRole("button", { name: "Home" }).click();
  await page.tap1("Continue");
  await page.getByRole("button", { name: `Pay ₦${before.toLocaleString("en-NG")}` }).waitFor();
  assert.equal(await page.getByText(/invite code|first purchase/i).count(), 0);
  assert.deepEqual(page.errors, []);
});

test("an inviter shares a code, and the discount comes off the next price by itself", opts, async () => {
  shopIs({ ...on, accounts: true, invites: true });
  await nothingBought();
  const page = await phone({ width: 360, height: 800 });
  await page.shot("invite-4-home");
  await page.tap1(/Give ₦100, get ₦100/);
  await page.shot("invite-5-signed-out");
  await page.tap1("Sign in to get your code");
  await codesAgain();
  await typeCode(page, "earner@example.com");
  await page.locator("form").getByRole("button", { name: "Sign in" }).click();
  const code = await page.getByLabel("Your invite code").innerText(); // back where they were
  assert.match(code, /^[A-Z2-9]{7}$/);
  await page.tap1("Share your code");
  assert.ok((await page.evaluate(() => window.__native.shared.at(-1))).includes(code));
  const { rows: [o] } = await pg.query("INSERT INTO orders (reference, amount_kobo) VALUES ('ENA-FRIENDPAID', 1) RETURNING id");
  await pg.query("INSERT INTO rewards (account_id, order_id, state, ready_at) SELECT id, $1, 'ready', now() FROM accounts WHERE email = 'earner@example.com'", [o.id]);
  await page.tap1("Back"); await page.tap1(/Give ₦100, get ₦100/);
  await page.getByText("1 × ₦100").waitFor();
  await page.shot("invite-6-ready");
  await noSideScroll(page);
  await toPrice(page, "earner@example.com");
  await page.getByText("Invite discount").waitFor();
  assert.equal(await page.getByText("Have an invite code?").count(), 0);
  await page.shot("invite-7-used");
  await page.tap1(/^Pay ₦/);
  await page.getByText("Waiting for your payment").waitFor();
  const ref = await lastRef(page);
  const { rows: [order] } = await pg.query("SELECT amount_kobo, service_charge_kobo, metadata FROM orders WHERE reference = $1", [ref]);
  assert.equal(order.metadata.saving.why, "reward");
  assert.equal(world.transactions[ref].amount, order.amount_kobo);
  assert.deepEqual(page.errors, []);
});

test("a bill takes the code too, and one that has no service charge doesn't ask for it", opts, async () => {
  shopIs({ ...on, accounts: true, invites: true });
  await nothingBought(); await invited("inviter@example.com");
  const page = await phone({ width: 360, height: 800 });
  await page.tap1("Airtime");
  await page.getByLabel("Phone number").fill("08031112223");
  await page.locator('label:has-text("₦1,000")').click();
  await page.getByLabel("Email for the receipt").fill("friend@example.com");
  await page.tap1("Continue");
  await page.getByRole("button", { name: "Pay ₦1,000" }).waitFor();
  assert.equal(await page.getByText("Have an invite code?").count(), 0);
  await page.reload();
  await page.tap1("TV");
  await page.locator('label:has-text("DStv")').click();
  await page.getByLabel("Smartcard or IUC number").fill("1212121212");
  await page.getByLabel("Your phone number").fill("08031112223");
  await page.getByLabel("Email for the receipt").fill("friend@example.com");
  await page.tap1("See plans and prices");
  await page.tap1(/DStv Padi/);
  await page.tap1("Have an invite code?");
  await page.getByLabel("Invite code").fill("ADA2345");
  await page.tap1("Use the code");
  await page.getByText("First purchase discount").waitFor();
  await page.tap1("Pay ₦4,400");
  await page.getByText("Waiting for your payment").waitFor();
  assert.equal(world.transactions[await lastRef(page)].amount, 440000);
});

test("with invites off the app never mentions them", opts, async () => {
  shopIs({ ...on, accounts: true });
  await nothingBought();
  const page = await phone();
  assert.equal(await page.getByText(/Give ₦100/).count(), 0);
  await help(page);
  assert.equal(await page.getByText(/Give ₦100/).count(), 0);
  await toPrice(page);
  assert.equal(await page.getByText("Have an invite code?").count(), 0);
});

/* ---------------------------------------------------------------- the wallet */
const withWallet = { ...on, accounts: true, wallet: true };
const balanceOf = async (email) => Number((await pg.query("SELECT balance_kobo FROM wallets w JOIN accounts a ON a.id = w.account_id WHERE a.email = $1", [email])).rows[0]?.balance_kobo ?? 0) / 100;
async function addMoney(page, amount) {
  await help(page);
  await page.tap1(/^Wallet/);
  await page.tap1("Add money");
  await page.locator(`label:has-text("₦${amount}")`).click();
  await page.tap1("Continue");
  await page.getByText("Waiting for your payment").waitFor();
  paid(await lastRef(page));
  await page.getByText("The money is in your wallet").waitFor({ timeout: 15000 });
}

test("money is added to the wallet, pays for a token with one tap, and goes back with a code", opts, async () => {
  shopIs(withWallet); await nothingBought();
  const page = await phone({ width: 360, height: 800 });
  await help(page);
  await page.tap1(/^Wallet/);
  await page.shot("wallet-1-signed-out");
  await page.tap1("Sign in to use a wallet");
  await codesAgain();
  await typeCode(page, "wallet@example.com");
  await page.locator("form").getByRole("button", { name: "Sign in" }).click();
  await page.getByText("You have").waitFor(); // back where they were
  await page.tap1("Add money");
  await page.shot("wallet-2-add");
  await page.getByLabel("Or another amount (₦)").fill("500");
  await page.tap1("Continue");
  await page.getByText("Choose from ₦1,000 to ₦20,000").waitFor();
  await addMoney(page, "10,000");
  await toPrice(page, "wallet@example.com");
  await page.getByRole("button", { name: "Pay from wallet (₦10,000)" }).waitFor();
  await page.shot("wallet-3-pay");
  await noSideScroll(page);
  const pages = Object.keys(world.transactions).length;
  await page.getByRole("button", { name: /Pay from wallet/ }).dblclick();
  await page.getByText("Your token is ready").waitFor({ timeout: 15000 });
  assert.equal(Object.keys(world.transactions).length, pages, "no payment page was opened");
  assert.equal(await balanceOf("wallet@example.com"), 4900);
  await help(page);
  await page.tap1(/^Wallet/);
  await page.getByText("−₦5,100").waitFor();
  await page.shot("wallet-4-history");
  await noSideScroll(page);
  await page.tap1("Send it back to me");
  await page.shot("wallet-5-take-out");
  await page.tap1("Email me a code");
  await page.getByLabel("6-digit code").fill(mail());
  await page.tap1("Send ₦4,900 back to me");
  await page.getByText("We have your request").waitFor();
  await help(page);
  await page.tap1(/^Wallet/);
  await page.getByText("₦4,900 is going back to you.").waitFor();
  await page.shot("wallet-6-on-its-way");
  assert.equal(await balanceOf("wallet@example.com"), 0);
  await toPriceAgain(page);
  assert.equal(await page.getByRole("button", { name: /Pay from wallet/ }).count(), 0, "an empty wallet isn't offered");
  assert.deepEqual(page.errors, []);
});
/** The meter is known now, so the price is one tap away. */
async function toPriceAgain(page) {
  await page.locator("#tabs").getByRole("button", { name: "Home" }).click();
  await page.tap1("Continue");
  await page.getByRole("heading", { name: /You pay/ }).waitFor();
}

test("when the answer to a wallet payment is lost, trying again pays once, also after the app was closed", opts, async () => {
  shopIs(withWallet);
  const page = await phone({ width: 360, height: 800 });
  await signIn(page, "lost@example.com");
  await addMoney(page, "20,000");
  await toPrice(page, "lost@example.com");
  let first = true;
  await page.route("**/api/disco/initialize", async (r) => { if (!first) return r.fallback(); first = false; await r.fetch({ url: r.request().url().replace("https://www.enapoint.com", new URL(page.url()).origin) }); await r.abort(); });
  await page.getByRole("button", { name: /Pay from wallet/ }).click();
  await page.getByText(/it can't be paid twice/).waitFor();
  assert.equal(await balanceOf("lost@example.com"), 14900);
  await page.reload();
  await toPriceAgain(page);
  await page.getByRole("button", { name: /Pay from wallet/ }).click();
  await page.getByText("Your token is ready").waitFor({ timeout: 15000 });
  assert.equal(await balanceOf("lost@example.com"), 14900);
  await toPriceAgain(page); // a new purchase of the same thing is a new payment
  await page.getByRole("button", { name: /Pay from wallet/ }).click();
  await page.getByText("Your token is ready").waitFor({ timeout: 15000 });
  assert.equal(await balanceOf("lost@example.com"), 9800);
  // A lost answer, and then something else is bought: the app finds out about the first one before it takes money again.
  first = true;
  await toPriceAgain(page);
  await page.getByRole("button", { name: /Pay from wallet/ }).click();
  await page.getByText(/it can't be paid twice/).waitFor();
  await page.reload();
  await page.getByRole("textbox", { name: "Amount in naira" }).fill("2000");
  await toPriceAgain(page);
  await page.getByRole("button", { name: /Pay from wallet/ }).click();
  await page.getByText("Your last payment did go through").waitFor();
  assert.equal(await balanceOf("lost@example.com"), 4700);
  await page.getByRole("button", { name: /Pay from wallet/ }).click();
  await page.getByText("Your token is ready").waitFor({ timeout: 15000 });
  assert.equal(await balanceOf("lost@example.com"), 2600);
});

test("a refund that is waiting can go to the wallet instead", opts, async () => {
  shopIs(withWallet);
  const page = await phone({ width: 360, height: 800 });
  await signIn(page, "back@example.com");
  await toPrice(page, "back@example.com");
  await page.tap1(/^Pay ₦/);
  await page.getByText("Waiting for your payment").waitFor();
  const ref = await lastRef(page);
  world.vtpass.answer = "refused";
  paid(ref);
  await until(async () => (await pg.query("SELECT 1 FROM orders WHERE reference = $1 AND status = 'paid'", [ref])).rows.length);
  await pg.query("UPDATE orders SET metadata = jsonb_set(metadata, '{disco,state}', '\"refund-due\"') WHERE reference = $1", [ref]);
  world.vtpass.answer = "delivered";
  await page.getByText("Put it in my wallet instead").waitFor({ timeout: 20000 });
  await page.shot("wallet-7-refund");
  await page.tap1(/Put it in my wallet instead/);
  await page.getByText(/goes back to your wallet/).waitFor();
  assert.equal(await balanceOf("back@example.com"), 0, "a person still approves it");
});

test("with the wallet off nothing is offered, but money in it can still be taken out", opts, async () => {
  shopIs(withWallet);
  const page = await phone({ width: 360, height: 800 });
  await signIn(page, "off@example.com");
  await addMoney(page, "10,000");
  shopIs({ ...on, accounts: true });
  await page.reload();
  await toPrice(page, "off@example.com");
  assert.equal(await page.getByRole("button", { name: /Pay from wallet/ }).count(), 0);
  await page.reload();
  await help(page);
  await page.tap1(/^Wallet/);
  await page.getByRole("button", { name: "Send it back to me" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Add money" }).count(), 0);
  const other = await phone();
  await help(other);
  assert.equal(await other.getByRole("button", { name: /^Wallet/ }).count(), 0);
});
