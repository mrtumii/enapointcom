import { SITE, ApiError, api, clearReminders, closePage, isNative, onResume, openPage, payUrl, setReminder, shareText, store } from "./native.js";
import { SELLS_UNITS } from "./version.js";
import { LOW_KWH, ago, cleanMeter, esc, groupMeter, kwh, money, orderState, sales, validEmail, validMeter } from "./logic.js";

const $ = (s, el = document) => el.querySelector(s);
const view = $("#view");

const state = {
  shop: null, shopError: "", live: {}, meters: [], orders: [], me: {}, currency: null,
  tab: "power", stack: [{ name: "power" }], buy: { amount: 5000 }, polling: 0,
};
const now = () => state.stack[state.stack.length - 1];

/* ---------------------------------------------------------------- pieces */
const ICONS = {
  power: '<path d="M13 3 5 13.5h6L10 21l9-11h-6.2z"/>',
  shop: '<path d="M4 8h16l-1.2 12H5.2zM8.5 8V6.5a3.5 3.5 0 0 1 7 0V8"/>',
  orders: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9.5 8.5h5M9.5 12.5h5"/>',
  help: '<path d="M4 5h16v11H11l-4.5 4V16H4z"/>',
  back: '<path d="m14.5 5-7 7 7 7"/>',
  next: '<path d="m9.5 6 6 6-6 6"/>',
};
const icon = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
const head = (title, back) => `<header class="top">${back ? `<button class="back" data-act="back" aria-label="Back">${icon("back")}</button>` : ""}<h1>${esc(title)}</h1></header>`;
const row = (k, v) => `<div class="row"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`;
const field = (name, label, attrs = "", value = "") =>
  `<label class="field"><span>${esc(label)}</span><input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const link = (act, label, sub = "") => `<button class="item" data-act="${act}"><span><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span>${icon("next")}</button>`;
const errorBox = '<p class="error" role="alert" hidden></p>';
const spin = (text) => `<p class="spin" role="status"><i></i>${esc(text)}</p>`;

function fail(form, message) {
  const box = $(".error", form);
  box.textContent = message;
  box.hidden = !message;
  if (message) box.scrollIntoView({ block: "nearest" });
}
/** Runs a form's work once: the button stays off until it finishes, so a double tap can't order twice. */
async function busy(form, label, work) {
  const button = $("[type=submit]", form);
  if (button.disabled) return;
  const before = button.textContent;
  button.disabled = true;
  button.textContent = label;
  fail(form, "");
  try { await work(); } catch (e) {
    if (!(e instanceof ApiError)) console.error(e);
    fail(form, e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
  }
  button.disabled = false;
  button.textContent = before;
}

/* ---------------------------------------------------------------- moving around */
function go(name, params = {}) { state.stack.push({ name, ...params }); draw(true); }
function back() { if (state.stack.length > 1) state.stack.pop(); draw(true); }
function tab(name) { state.tab = name; state.stack = [{ name }]; draw(true); }

/** Leads with what is on sale: units once the server sells them, the shop until then. */
const unitsOn = () => sales(SELLS_UNITS && state.shop).any;
const homeTab = () => (unitsOn() || state.meters.length ? "power" : "shop");
const tabs = () => {
  const meters = ["power", unitsOn() ? "Power" : "Meters"], shop = ["shop", "Shop"];
  return [...(unitsOn() ? [meters, shop] : [shop, meters]), ["orders", "Orders"], ["help", "Help"]];
};

function draw(moved) {
  state.polling++; // any older polling stops here
  const page = now();
  view.innerHTML = PAGES[page.name](page);
  view.className = `page-${page.name}`;
  $("#tabs").innerHTML = tabs()
    .map(([id, label]) => `<button data-act="tab:${id}"${state.tab === id ? ' aria-current="page"' : ""}>${icon(id)}<span>${label}</span></button>`).join("");
  if (moved) { scrollTo(0, 0); view.focus({ preventScroll: true }); }
  AFTER[page.name]?.(page);
}

/* ---------------------------------------------------------------- data */
async function loadShop() {
  try {
    state.shop = await api("/api/shop");
    state.shopError = "";
    state.currency ??= state.shop.defaultCurrency;
    if (currencies().length === 1) state.currency = currencies()[0];
  } catch (e) { state.shopError = e.message; }
  const box = $("#notice");
  box.hidden = !state.shopError;
  box.innerHTML = state.shopError ? `<span>${esc(state.shopError)}</span><button data-act="retry">Try again</button>` : "";
}
async function loadLive(number) {
  try { state.live[number] = { ...(await api(`/api/meters/${encodeURIComponent(number)}/live`)).live, at: Date.now() }; }
  catch (e) { state.live[number] = { error: e.message, status: e.status, at: Date.now() }; }
}
const saveMeters = () => store.set("meters", state.meters);
const saveOrders = () => store.set("orders", state.orders.slice(0, 200));
async function rememberMe(form) {
  for (const k of ["name", "email", "phone", "address", "state"]) if (form[k]) state.me[k] = form[k].trim();
  await store.set("me", state.me);
}

/* ---------------------------------------------------------------- Power */
function meterCard(m) {
  const live = state.live[m.number];
  const known = typeof live?.remainingKwh === "number";
  const low = known && live.remainingKwh <= LOW_KWH;
  // The bar is full at 200 kWh, the same scale the website uses.
  const fill = known ? Math.max(3, Math.min(100, live.remainingKwh / 2)) : 0;
  const note = !live ? "Reading the meter…" : live.error ? live.error
    : `${low ? "Running low. " : ""}${live.online ? "Reported" : "Offline. Last reading"} ${ago(live.updatedAt)}`;
  return `<button class="meter${low ? " low" : ""}" data-act="meter:${esc(m.number)}">
    <span class="line"><i style="height:${fill}%"></i></span>
    <span class="body"><span class="name">${esc(m.label || "My meter")}</span><span class="digits">${esc(groupMeter(m.number))}</span>
    <span class="kwh"><b>${known ? kwh(live.remainingKwh) : "—"}</b> kWh left</span><small>${esc(note)}</small></span></button>`;
}

function power() {
  const s = sales(SELLS_UNITS && state.shop);
  const main = s.any ? '<button class="btn" data-act="buy">Buy units</button>' : "";
  return `<header class="top home"><img src="img/mark.webp" alt="" width="34" height="35"><h1>${s.any ? "Power" : "Meters"}</h1></header>
    ${state.meters.map(meterCard).join("")}
    ${state.meters.length ? main : `<section class="empty"><h2>See what's left before it runs out</h2><p>Add your ENA meter to see its balance here. No account and no password.</p></section>${main}`}
    <button class="btn ghost" data-act="add">Add a meter</button>
    <div class="list">${link("register", "Register a new ENA meter", "For a meter that has just been installed")}</div>`;
}

function buy() {
  const s = sales(SELLS_UNITS && state.shop);
  const b = state.buy;
  const amounts = state.shop?.topups?.amounts ?? [];
  const disco = s.discos?.list.find((d) => d.id === b.disco);
  const other = s.anyAmount && !amounts.includes(b.amount) ? b.amount : "";
  return `${head("Buy units", true)}<form data-form="review" novalidate>
    ${s.discos ? `<label class="field"><span>Who supplies this meter?</span><select name="disco">${s.ena ? '<option value="">ENA meter</option>' : ""}${s.discos.list.map((d) => `<option value="${esc(d.id)}"${d.id === b.disco ? " selected" : ""}>${esc(d.name)}</option>`).join("")}</select></label>
      <label class="field"${disco || !s.ena ? "" : " hidden"} data-type><span>Meter type</span><select name="type"><option value="prepaid">Prepaid (you get a token)</option><option value="postpaid"${b.type === "postpaid" ? " selected" : ""}>Postpaid (you pay a bill)</option></select></label>` : ""}
    ${field("meterNumber", "Meter number", 'inputmode="numeric" autocomplete="off" maxlength="25" placeholder="4512 8890 231"', groupMeter(b.meterNumber))}
    <fieldset><legend>Amount</legend><div class="chips">${amounts.map((n) => `<label><input type="radio" name="amount" value="${n}"${n === b.amount ? " checked" : ""}><span>₦${n.toLocaleString("en-NG")}</span></label>`).join("")}</div></fieldset>
    ${s.anyAmount ? field("other", "Or another amount (₦)", 'inputmode="numeric" autocomplete="off" placeholder="7,500"', other) : ""}
    ${field("email", "Email for the receipt", 'type="email" autocomplete="email" autocapitalize="off"', b.email ?? state.me.email)}
    ${field("phone", "Phone", 'type="tel" autocomplete="tel"', b.phone ?? state.me.phone)}
    ${errorBox}<button class="btn" type="submit">Continue</button><p class="fine">You check the name and the price before you pay.</p></form>`;
}

function review({ quote }) {
  const b = state.buy;
  return `${head("Check before you pay", true)}<form data-form="pay"><dl class="sheet">
    ${quote.holder ? row("Name on the meter", quote.holder) : ""}${row("Meter", groupMeter(quote.meterNumber))}${row("Supplier", quote.supplier)}
    ${quote.unitsKwhMilli ? row("Units you get", `${kwh(quote.unitsKwhMilli / 1000)} kWh`) : ""}${row("Service charge", money(quote.serviceChargeKobo))}
    ${row("Receipt goes to", b.email)}<div class="row total"><dt>You pay</dt><dd>${money(quote.totalKobo)}</dd></div></dl>
    <p class="fine">Not your name? Go back and check the meter number. Units can't be moved to another meter.</p>
    ${errorBox}<button class="btn" type="submit">Pay ${money(quote.totalKobo)}</button>
    <p class="fine">The payment page opens inside the app. We never see your card details.</p></form>`;
}

function add() {
  return `${head("Add a meter", true)}<form data-form="add" novalidate>
    ${field("number", "Meter number", 'inputmode="numeric" autocomplete="off" maxlength="25" placeholder="4512 8890 231"')}
    ${field("label", "Name it (optional)", 'maxlength="30" placeholder="Home, shop, Mum\'s house"')}
    ${errorBox}<button class="btn" type="submit">Add meter</button><p class="fine">Saved on this phone only.</p></form>`;
}

function meter({ number }) {
  const m = state.meters.find((x) => x.number === number);
  if (!m) return power();
  const live = state.live[number];
  const s = sales(SELLS_UNITS && state.shop);
  return `${head(m.label || "My meter", true)}${meterCard(m)}
    ${live && !live.error ? `<dl class="sheet">${row("Status", live.online ? "Online" : "Offline")}${row("Load now", typeof live.powerKw === "number" ? `${kwh(live.powerKw, 2)} kW` : "—")}${row("Energy used in total", `${kwh(live.energyKwh)} kWh`)}</dl>` : ""}
    ${s.ena ? `<button class="btn" data-act="buyfor:${esc(number)}">Buy units for this meter</button>` : ""}
    <button class="btn ghost" data-act="refresh:${esc(number)}">Read the meter again</button>
    <label class="switch"><span><b>Weekly reminder</b><small>A nudge from this phone to check the balance</small></span><input type="checkbox" role="switch" data-remind="${esc(number)}"${m.remind ? " checked" : ""}></label>${errorBox}
    ${live?.status === 404 ? `<div class="list">${link("register", "Register this meter", "So we can connect it to our network")}</div>` : ""}
    <button class="plain" data-act="forget:${esc(number)}">Remove this meter from the phone</button>`;
}

function register() {
  return `${head("Register a meter", true)}<form data-form="register" novalidate>
    ${field("meterNumber", "Meter number", 'inputmode="numeric" autocomplete="off" maxlength="25"', now().number)}
    ${field("holderName", "Name on the meter account", 'autocomplete="name" maxlength="120"', state.me.name)}
    ${field("email", "Email", 'type="email" autocomplete="email" autocapitalize="off"', state.me.email)}
    ${field("phone", "Phone", 'type="tel" autocomplete="tel"', state.me.phone)}
    ${field("address", "Address of the meter", 'autocomplete="street-address" maxlength="300"')}
    ${field("state", "State", 'autocomplete="address-level1" maxlength="60"')}
    <label class="field"><span>Meter type</span><select name="meterType"><option value="single-phase">Single phase</option><option value="three-phase">Three phase</option></select></label>
    ${errorBox}<button class="btn" type="submit">Register meter</button>
    <p class="fine">We use these details to check and serve your meter. <button type="button" class="inline" data-act="open:/privacy">Privacy</button></p></form>`;
}

function done({ title, text }) {
  return `${head(title, true)}<p class="lead">${esc(text)}</p><button class="btn" data-act="home">Done</button>`;
}

/* ---------------------------------------------------------------- Shop */
const unit = (p) => (state.currency === "USD" ? p.priceUsd * 100 : p.priceNgn * 100);
const product = (id) => state.shop?.products.find((p) => p.id === id);
/** Only the currencies the site can take right now. */
const currencies = () => ["NGN", "USD"].filter((c) => state.shop?.providers?.[c] !== null);
const toggle = () => currencies().length < 2 ? "" : `<div class="seg" role="group" aria-label="Currency">${["NGN", "USD"].map((c) => `<button data-act="currency:${c}" aria-pressed="${state.currency === c}">${c === "NGN" ? "₦ Naira" : "$ Dollars"}</button>`).join("")}</div>`;

function shop() {
  if (!state.shop) return `${head("Shop")}${state.shopError ? "" : spin("Loading the shop…")}`;
  const groups = [...new Set(state.shop.products.map((p) => p.category))];
  return `${head("Shop")}${toggle()}${groups.map((g) => `<h2>${esc(g)}</h2><div class="list goods">${state.shop.products.filter((p) => p.category === g).map((p) =>
    `<button class="item" data-act="product:${esc(p.id)}"><img src="img/${esc(p.image)}.webp" alt="" loading="lazy"><span><b>${esc(p.name)}</b><small>${unit(p) ? `${money(unit(p), state.currency)} · ${esc(p.unit)}` : "Price on request"}</small></span>${icon("next")}</button>`).join("")}</div>`).join("")}`;
}

function productPage({ id, quantity }) {
  const p = product(id);
  if (!p) return shop();
  const overNaira = state.currency === "NGN" && quantity > p.maxNgnQuantity;
  return `${head(p.name, true)}<img class="hero" src="img/${esc(p.image)}.webp" alt="${esc(p.name)}">
    <p class="price">${unit(p) ? `${money(unit(p), state.currency)} <small>${esc(p.unit)}, VAT included</small>` : "Price on request"}</p>
    <p>${esc(p.description)}</p>
    ${p.buyable ? `${toggle()}<div class="qty"><span>Quantity</span><button data-act="qty:-1" aria-label="One less"${quantity <= 1 ? " disabled" : ""}>−</button><b aria-live="polite">${quantity}</b><button data-act="qty:1" aria-label="One more"${quantity >= state.shop.maxQuantity ? " disabled" : ""}>+</button></div>
      ${overNaira ? '<p class="fine">An order this large is charged in US dollars.</p>' : ""}
      ${state.currency === "NGN" && state.shop.providers?.NGN === "paystack" && !overNaira
        ? '<button class="btn" data-act="deliver">Continue</button>'
        : `<form data-form="checkout">${errorBox}<button class="btn" type="submit">Pay ${overNaira ? "in US dollars" : money(unit(p) * quantity, state.currency)}</button></form>`}`
      : '<button class="btn" data-act="quote">Ask for a price</button>'}
    <ul class="policy">${state.shop.policy.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
    <button class="plain" data-act="open:/shop/terms">Delivery and returns</button>`;
}

function deliver({ id, quantity }) {
  const p = product(id);
  return `${head("Where should we deliver?", true)}<form data-form="checkout" novalidate>
    <dl class="sheet">${row(`${quantity} × ${p.name}`, money(unit(p) * quantity))}</dl>
    ${field("name", "Full name", 'autocomplete="name" maxlength="120"', state.me.name)}
    ${field("email", "Email for the receipt", 'type="email" autocomplete="email" autocapitalize="off"', state.me.email)}
    ${field("phone", "Phone", 'type="tel" autocomplete="tel"', state.me.phone)}
    ${field("address", "Delivery address", 'autocomplete="street-address" maxlength="300"', state.me.address)}
    ${field("state", "State", 'autocomplete="address-level1" maxlength="60"', state.me.state)}
    <p class="fine">Delivery is quoted after you pay and is not in this price. No refunds; faulty items are replaced.</p>
    ${errorBox}<button class="btn" type="submit">Pay ${money(unit(p) * quantity)}</button></form>`;
}

/* ---------------------------------------------------------------- Orders */
function orders() {
  return `${head("Orders")}${state.orders.length ? `<div class="list">${state.orders.map((o) =>
    `<button class="item" data-act="order:${esc(o.ref)}"><span><b>${esc(o.title)}</b><small>${money(o.amount, o.currency)} · ${esc(new Date(o.at).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }))}</small></span><em class="${o.tone}">${esc(o.label)}</em></button>`).join("")}</div>`
    : '<section class="empty"><h2>No orders yet</h2><p>Every payment you start in this app is kept here with its order number, even if the connection drops.</p></section>'}`;
}

function order({ ref }) {
  const o = state.orders.find((x) => x.ref === ref);
  if (!o) return orders();
  return `${head("Order", true)}<section class="status ${o.tone}"><h2>${esc(o.heading)}</h2><p>${esc(o.text)}</p>${o.poll ? spin("Checking…") : ""}</section>
    ${o.token ? `<p class="token" aria-label="Token">${esc(groupMeter(o.token))}</p>` : ""}
    <dl class="sheet">${row("Order number", o.ref)}${row("For", o.title)}${o.meter ? row("Meter", groupMeter(o.meter)) : ""}${o.units ? row("Units", `${o.units} kWh`) : ""}${row(o.paid ? "Paid" : "Amount", money(o.amount, o.currency))}</dl>
    ${o.canPay && o.url ? `<button class="btn" data-act="payagain:${esc(ref)}">Open the payment page</button>` : ""}
    <button class="btn ghost" data-act="share:${esc(ref)}">Share</button>
    <button class="btn ghost" data-act="helpfor:${esc(ref)}">Get help with this order</button>`;
}

function setOrder(o, result) {
  const s = orderState(result);
  Object.assign(o, { tone: s.tone, label: s.label, heading: s.title, text: s.text, poll: s.poll, canPay: Boolean(s.canPay), paid: result.status === "paid" });
  if (result.order) {
    o.amount = result.order.amountKobo; o.currency = result.order.currency;
    if (result.order.unitsKwhMilli) o.units = kwh(result.order.unitsKwhMilli / 1000);
  }
  if (result.disco) { o.token = result.disco.token; if (result.disco.units) o.units = result.disco.units; }
}
async function refreshOrder(o) {
  setOrder(o, await api(`/api/payments/verify/${encodeURIComponent(o.ref)}`));
  await saveOrders();
}
/** Asks about an open order until it settles, less and less often, for as long as it is on screen. */
async function watch(o) {
  const mine = state.polling;
  for (let i = 0; i < 60; i++) {
    const was = o.paid;
    try { await refreshOrder(o); } catch (e) {
      if (mine !== state.polling) return;
      if (e.status === 404) { fail404(o); return; }
    }
    if (mine !== state.polling) return;
    if (!was && o.paid) closePage();
    if (JSON.stringify([o.heading, o.poll]) !== o.shown) { o.shown = JSON.stringify([o.heading, o.poll]); return draw(); }
    if (!o.poll) return;
    await new Promise((r) => setTimeout(r, i < 20 ? 4000 : 10000));
    if (mine !== state.polling) return;
  }
}
function fail404(o) { Object.assign(o, { tone: "bad", label: "Not found", heading: "We couldn't find this order", text: "Email info@enapoint.com with the order number.", poll: false }); draw(); }

/** Keeps the order on the phone before the payment page opens, so it can't be lost. */
async function startOrder(o, url) {
  const safe = payUrl(url);
  if (!safe) throw new ApiError("We couldn't open the payment page. You haven't been charged.", 0);
  const saved = { ...o, url: safe, at: Date.now() };
  setOrder(saved, { status: "pending" });
  state.orders.unshift(saved);
  await saveOrders();
  state.tab = "orders";
  state.stack = [{ name: "orders" }, { name: "order", ref: o.ref }];
  draw(true);
  await openPage(safe, () => { if (now().ref === o.ref) draw(); });
}

/* ---------------------------------------------------------------- Help */
function help() {
  return `${head("Help")}<div class="list">${link("write:support", "Write to us", "We reply by email within one working day")}
    <a class="item" href="tel:+2348179189600"><span><b>Call Enapoint</b><small>+234 817 918 9600</small></span>${icon("next")}</a>
    <a class="item" href="mailto:info@enapoint.com"><span><b>Email</b><small>info@enapoint.com</small></span>${icon("next")}</a></div>
    <h2>Common questions</h2>
    <details><summary>I paid and nothing happened</summary><p>Open Orders and tap the payment. If it says Waiting, your payment is safe and you don't need to pay again. Tap Get help and we'll trace it with the order number.</p></details>
    <details><summary>Which meters work here?</summary><p>${unitsOn() ? "ENA prepaid meters." : "You can save and check ENA prepaid meters that are connected to our network. This app doesn't sell electricity units."}${sales(SELLS_UNITS && state.shop).discos ? " You can also buy tokens for the electricity companies listed when you buy." : unitsOn() ? " This app can't sell tokens for other companies' meters." : ""}</p></details>
    <details><summary>Do I need an account?</summary><p>No. Your meters, details and orders are kept on this phone only.</p></details>
    <details><summary>Can I get a refund on a product?</summary><p>No refunds, but faulty, damaged or wrong items are replaced.</p></details>
    <h2>Your data</h2><div class="list">${link("open:/privacy", "Privacy policy")}${link("open:/shop/terms", "Delivery and returns")}${link("write:delete", "Ask us to delete my data", "For details we hold about you")}</div>
    <button class="plain" data-act="wipe">Clear everything saved on this phone</button>`;
}

const LETTERS = {
  support: { title: "Write to us", topic: "support", text: "" },
  sales: { title: "Ask for a price", topic: "sales", text: "" },
  delete: { title: "Delete my data", topic: "support", text: "Please delete the personal data you hold about me. My meter number or order number is: " },
};
function write({ kind, about }) {
  const l = LETTERS[kind];
  return `${head(l.title, true)}<form data-form="write" novalidate>${field("name", "Your name", 'autocomplete="name" maxlength="120"', state.me.name)}
    ${field("email", "Email", 'type="email" autocomplete="email" autocapitalize="off"', state.me.email)}
    <label class="field"><span>Message</span><textarea name="message" rows="6" maxlength="4000">${esc(about ? `Please send me a price for: ${about}. ` : l.text)}</textarea></label>
    ${errorBox}<button class="btn" type="submit">Send</button></form>`;
}
function helpfor({ ref }) {
  return `${head("Get help", true)}<form data-form="helpfor" novalidate><p>Order ${esc(ref)}. You'll get a case number straight away.</p>
    <label class="field"><span>What went wrong?</span><textarea name="message" rows="5" maxlength="2000"></textarea></label>
    ${errorBox}<button class="btn" type="submit">Send</button></form>`;
}

const PAGES = { power, buy, review, add, meter, register, done, shop, product: productPage, deliver, orders, order, help, write, helpfor };
const AFTER = {
  power: () => readMeters(state.meters.map((m) => m.number)),
  meter: ({ number }) => readMeters([number]),
  order: ({ ref }) => { const o = state.orders.find((x) => x.ref === ref); if (o?.poll) watch(o); },
};
/** Reads each meter at most once a minute, then redraws if its page is still open. */
async function readMeters(numbers) {
  const due = numbers.filter((n) => !state.live[n] || Date.now() - state.live[n].at > 60000);
  if (!due.length) return;
  const page = now();
  await Promise.all(due.map(loadLive));
  if (now() === page) draw();
}

/* ---------------------------------------------------------------- taps */
const ACTIONS = {
  back, home: () => tab(state.tab), tab, add: () => go("add"),
  buy: () => go("buy"),
  buyfor: (n) => { state.buy = { ...state.buy, meterNumber: n, disco: "" }; go("buy"); },
  meter: (n) => { if (now().name !== "meter") go("meter", { number: n }); },
  refresh: async (n) => { delete state.live[n]; draw(); },
  register: () => go("register", { number: now().number }),
  retry: async () => { await loadShop(); state.live = {}; draw(); },
  currency: async (c) => { state.currency = c; await store.set("currency", c); draw(); },
  product: (id) => go("product", { id, quantity: 1 }),
  qty: (d) => { now().quantity = Math.min(state.shop.maxQuantity, Math.max(1, now().quantity + Number(d))); draw(); },
  deliver: () => go("deliver", { id: now().id, quantity: now().quantity }),
  quote: () => go("write", { kind: "sales", about: product(now().id).name }),
  order: (ref) => { const o = state.orders.find((x) => x.ref === ref); if (o && o.tone !== "ok") o.poll = true; go("order", { ref }); },
  payagain: (ref) => openPage(state.orders.find((x) => x.ref === ref).url, () => draw()),
  share: (ref) => {
    const o = state.orders.find((x) => x.ref === ref);
    shareText([`Enapoint order ${o.ref}`, o.title, o.meter && `Meter ${groupMeter(o.meter)}`, o.token && `Token ${groupMeter(o.token)}`, o.units && `${o.units} kWh`, `${money(o.amount, o.currency)}: ${o.label}`].filter(Boolean).join("\n"));
  },
  helpfor: (ref) => go("helpfor", { ref }),
  write: (kind) => go("write", { kind }),
  open: (path) => openPage(SITE + path),
  forget: async (n) => {
    const m = state.meters.find((x) => x.number === n);
    if (m?.remind) await clearReminders([m.id]);
    state.meters = state.meters.filter((x) => x.number !== n);
    await saveMeters(); tab("power");
  },
  wipe: (_, button) => {
    if (!button.dataset.sure) { button.dataset.sure = "1"; button.textContent = "Tap again to clear meters, orders and details"; return; }
    clearReminders(state.meters.filter((m) => m.remind).map((m) => m.id));
    store.clear();
    Object.assign(state, { meters: [], orders: [], me: {}, live: {}, buy: { amount: 5000 } });
    tab("power");
  },
};
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  const [act, ...rest] = el.dataset.act.split(":");
  ACTIONS[act](rest.join(":"), el);
});

document.addEventListener("change", async (e) => {
  const el = e.target;
  if (el.name === "disco") $("[data-type]").hidden = !el.value;
  if (el.name === "amount") { const o = $("[name=other]"); if (o) o.value = ""; }
  if (el.dataset.remind) {
    const m = state.meters.find((x) => x.number === el.dataset.remind);
    const ok = await setReminder(m.id, m.label || "your meter", el.checked);
    if (!ok) { el.checked = false; fail(view, "Notifications are off for ENA Point. Turn them on in the iPhone's Settings."); }
    m.remind = el.checked;
    await saveMeters();
  }
});
document.addEventListener("input", (e) => {
  if (e.target.name === "other" && e.target.value) document.querySelectorAll("[name=amount]").forEach((r) => { r.checked = false; });
});

/* ---------------------------------------------------------------- forms */
const FORMS = {
  async add(f) {
    const number = cleanMeter(f.number);
    if (!validMeter(number)) throw new ApiError("The meter number should be 6 to 20 digits.");
    if (!state.meters.some((m) => m.number === number)) {
      state.meters.push({ number, label: f.label.trim(), id: Math.max(0, ...state.meters.map((m) => m.id)) + 1 });
      await saveMeters();
    }
    tab("power");
  },
  async register(f) {
    if (!validMeter(f.meterNumber)) throw new ApiError("The meter number should be 6 to 20 digits.");
    const r = await api("/api/meters/register", { ...f, meterNumber: cleanMeter(f.meterNumber) });
    await rememberMe({ name: f.holderName, email: f.email, phone: f.phone });
    const number = r.meter.meterNumber;
    if (!state.meters.some((m) => m.number === number)) {
      state.meters.push({ number, label: "", id: Math.max(0, ...state.meters.map((m) => m.id)) + 1 });
      await saveMeters();
    }
    go("done", { title: "Meter registered", text: r.reply });
  },
  async review(f) {
    const typed = Number(String(f.other ?? "").replace(/[₦,\s]/g, ""));
    const amount = typed || Number(f.amount);
    state.buy = { disco: f.disco || "", type: f.type || "prepaid", meterNumber: cleanMeter(f.meterNumber), amount, email: f.email.trim(), phone: f.phone.trim() };
    const b = state.buy;
    if (!validMeter(b.meterNumber)) throw new ApiError("The meter number should be 6 to 20 digits.");
    if (!Number.isInteger(amount) || amount <= 0) throw new ApiError("Choose an amount, or type one in whole naira.");
    if (!validEmail(b.email)) throw new ApiError("Please enter a valid email address for your receipt.");
    if (b.disco && b.phone.replace(/\D/g, "").length < 10) throw new ApiError("Please enter your phone number. The electricity company asks for it.");
    const quote = await api("/api/meters/check", { meterNumber: b.meterNumber, amountNaira: amount, ...(b.disco ? { disco: b.disco, type: b.type } : {}) });
    await rememberMe({ email: b.email, phone: b.phone });
    go("review", { quote });
  },
  async pay() {
    const b = state.buy, { quote } = now();
    const body = { meterNumber: b.meterNumber, amountNaira: b.amount, email: b.email, phone: b.phone };
    const r = b.disco ? await api("/api/disco/initialize", { ...body, disco: b.disco, type: b.type }) : await api("/api/payments/initialize", body);
    await startOrder({ ref: r.reference, title: b.type === "postpaid" && b.disco ? `${quote.supplier} bill` : `${quote.supplier} units`, meter: b.meterNumber, amount: quote.totalKobo, currency: "NGN" }, r.authorizationUrl);
  },
  async checkout(f) {
    const { id, quantity } = now(), p = product(id);
    if (now().name === "deliver") {
      if (!f.name.trim() || !f.address.trim() || !f.state.trim()) throw new ApiError("Please fill in your name, delivery address and state.");
      if (!validEmail(f.email)) throw new ApiError("Please enter a valid email address for your receipt.");
      await rememberMe(f);
    }
    const r = await api("/api/shop/checkout", { ...f, product: id, quantity, currency: state.currency });
    const usd = r.currency === "USD";
    await startOrder({ ref: r.reference, title: `${quantity} × ${p.name}`, amount: (usd ? p.priceUsd : p.priceNgn) * 100 * quantity, currency: r.currency }, r.url);
  },
  async write(f) {
    const l = LETTERS[now().kind];
    const r = await api("/api/contact", { topic: l.topic, name: f.name, email: f.email, message: `${f.message}\n\nSent from the ENA Point iPhone app.` });
    await rememberMe(f);
    go("done", { title: "Message sent", text: r.reply });
  },
  async helpfor(f) {
    if (f.message.trim().length < 5) throw new ApiError("Please tell us what went wrong.");
    const r = await api("/api/help", { reference: now().ref, message: f.message });
    go("done", { title: r.caseNumber, text: `This is your case number. ${r.reply}` });
  },
};
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const form = e.target;
  const values = Object.fromEntries(new FormData(form).entries());
  document.activeElement?.blur();
  busy(form, "One moment…", () => FORMS[form.dataset.form](values));
});

/* ---------------------------------------------------------------- start */
[state.meters, state.orders, state.me, state.currency] = await Promise.all([
  store.get("meters", []), store.get("orders", []), store.get("me", {}), store.get("currency", null),
]);
const first = homeTab();
tab(first);
await loadShop();
if (state.stack.length === 1) { if (state.tab === first) tab(homeTab()); else draw(); }
onResume(async () => {
  await loadShop();
  // Never redraw over a form somebody is filling in.
  if (["power", "meter", "order", "shop"].includes(now().name)) draw();
});
if (isNative) document.documentElement.classList.add("native");
