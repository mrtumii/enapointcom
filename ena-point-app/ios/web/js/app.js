import { PHONE, SITE, ApiError, api, clearReminders, closePage, isNative, onBack, onKeyboard, onResume, openPage, payUrl, setReminder, shareText, store } from "./native.js";
import { SELLS_UNITS } from "./version.js";
import { LOW_KWH, ago, cleanMeter, esc, groupMeter, kwh, money, networkOf, orderState, phoneNumber, planLength, recents, sales, validEmail, validMeter } from "./logic.js";

const $ = (s, el = document) => el.querySelector(s);
const view = $("#view");

const state = {
  shop: null, shopError: "", live: {}, meters: [], orders: [], me: {}, currency: null,
  tab: "power", stack: [{ name: "power" }], buy: { amount: 5000 }, bill: {}, asking: false, polling: 0,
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
  ok: '<path d="m5.5 12.5 4.5 4.5 8.5-10"/>',
  wait: '<path d="M12 6.5V12l3.5 2.5"/><circle cx="12" cy="12" r="8.5"/>',
  bad: '<path d="M12 6v7.5M12 17.6v.1"/>',
  mail: '<path d="M3.5 6h17v12h-17zM4 6.5l8 6.5 8-6.5"/>',
  call: '<path d="M5 4h4l1.6 4.4L8.4 10a12 12 0 0 0 5.6 5.6l1.6-2.2L20 15v4a1.5 1.5 0 0 1-1.6 1.5A15 15 0 0 1 3.5 5.6 1.5 1.5 0 0 1 5 4z"/>',
  lock: '<path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
  truck: '<path d="M3 6.5h11v10H3zM14 10h4l3 3.2v3.3h-7"/><circle cx="7.5" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  bin: '<path d="M5 7h14M9.5 7V4.5h5V7M7 7l.8 12.5h8.4L17 7"/>',
  home: '<path d="M4 11 12 4l8 7v9h-5.5v-5.5h-5V20H4z"/>',
  airtime: '<path d="M7.5 2.5h9v19h-9zM10.8 18.5h2.4"/>',
  data: '<path d="M5 20v-4M9.7 20v-7M14.3 20V9M19 20V4"/>',
  tv: '<path d="M3.5 7.5h17V19h-17zM8 3l4 4.5L16 3"/>',
  internet: '<path d="M3 9.5a13 13 0 0 1 18 0M6.3 13a8.3 8.3 0 0 1 11.4 0M9.5 16.4a3.8 3.8 0 0 1 5 0M12 19.8v.1"/>',
  exam: '<path d="m2.5 9 9.5-4.5L21.5 9 12 13.5zM6.5 11v5c3 2.5 8 2.5 11 0v-5"/>',
  solar: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.7 1.7M17 17l1.7 1.7M18.7 5.3 17 7M7 17l-1.7 1.7"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
};
const icon = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
/** The four tabs carry the ENA name; pages opened from them carry a back button and their own title. */
const brand = (extra = "") => `<header class="bar"><img src="img/mark.svg" alt="" width="30" height="31"><p class="word"><b>ENA</b> Point</p>${extra}</header>`;
const head = (title, back) => back
  ? `<header class="bar"><button class="back" data-act="back" aria-label="Back">${icon("back")}</button><h1>${esc(title)}</h1></header>`
  : `${brand()}<h1 class="big">${esc(title)}</h1>`;
const row = (k, v) => `<div class="row"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`;
const field = (name, label, attrs = "", value = "") =>
  `<label class="field"><span>${esc(label)}</span><input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const link = (act, label, sub = "", sign = "") => `<button class="item" data-act="${act}">${sign ? `<i class="sign">${icon(sign)}</i>` : ""}<span><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span>${icon("next")}</button>`;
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

/** Leads with what is on sale: electricity and bills once the server sells them, the shop until then. */
const onSale = () => sales(SELLS_UNITS && state.shop);
const unitsOn = () => onSale().any;
const homeTab = () => (unitsOn() || state.meters.length ? "power" : "shop");
const tabs = () => {
  const meters = ["power", unitsOn() ? "Home" : "Meters"], shop = ["shop", "Shop"];
  return [...(unitsOn() ? [meters, shop] : [shop, meters]), ["orders", "Orders"], ["help", "Help"]];
};

function draw(moved) {
  state.polling++; // any older polling stops here
  const page = now();
  view.innerHTML = PAGES[page.name](page);
  view.className = `page-${page.name}${moved ? " in" : ""}`;
  $("#tabs").innerHTML = tabs()
    .map(([id, label]) => `<button data-act="tab:${id}"${state.tab === id ? ' aria-current="page"' : ""}>${icon(label === "Home" ? "home" : id)}<span>${label}</span></button>`).join("");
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

/** An ENA meter, drawn: a white case with a dark display and the energy line. */
const METER = `<svg class="art" viewBox="0 0 200 150" aria-hidden="true"><defs><linearGradient id="e" gradientUnits="userSpaceOnUse" x1="69" x2="100"><stop stop-color="#f7931e"/><stop offset=".5" stop-color="#f26b1d"/><stop offset="1" stop-color="#e3262e"/></linearGradient></defs>
  <rect x="48" y="8" width="104" height="134" rx="12" fill="#fff" stroke="#d5d9dd" stroke-width="1.5"/><path d="M140 9a11 11 0 0 1 11 11v110a11 11 0 0 1-11 11z" fill="#eceef0" stroke="none"/>
  <rect x="60" y="22" width="68" height="42" rx="6" fill="#16181b" stroke="none"/><path d="M69 52h50" stroke="#3a4047" stroke-width="5"/><path d="M69 52h31" stroke="url(#e)" stroke-width="5"/><path d="M69 34h12M87 34h12M105 34h12" stroke="#fff" stroke-width="4"/>
  <g fill="#e3e5e8" stroke="none">${[0, 1, 2].map((y) => [0, 1, 2].map((x) => `<rect x="${64 + x * 21}" y="${76 + y * 17}" width="17" height="12" rx="3"/>`).join("")).join("")}</g></svg>`;

function power() {
  const s = onSale();
  if (s.any) return home(s);
  return `${head("Meters")}
    ${state.meters.map(meterCard).join("")}
    ${state.meters.length ? "" : `<section class="empty">${METER}<h2>See what's left before it runs out</h2><p>Add your ENA meter to see its balance here. No account and no password.</p></section>`}
    <button class="btn${state.meters.length ? " ghost" : ""}" data-act="add">Add a meter</button>
    <div class="list">${link("register", "Register a new ENA meter", "For a meter that has just been installed", "plus")}</div>`;
}

const KINDS = {
  airtime: { name: "Airtime", ask: "Network" }, data: { name: "Data", ask: "Network" }, tv: { name: "TV", ask: "Which TV?" },
  internet: { name: "Internet", ask: "Provider" }, exam: { name: "Exam PINs", ask: "Which PIN?" },
};
const numberFor = (a) => (a.kind === "power" ? groupMeter(a.meterNumber) : a.account || "");

/** Electricity first, then what was bought before, then everything else. */
function home(s) {
  const before = recents(state.orders, s);
  const tile = (act, sign, name) => `<button class="tile" data-act="${act}">${icon(sign)}<span>${name}</span></button>`;
  return `${brand()}
    ${s.units ? `<section class="hero pay"><h1>Buy electricity</h1><p>${s.discos ? "Your token shows here and goes to your email. No wallet to fund." : "For your ENA meter. No wallet to fund."}</p><button class="btn" data-act="buy">Buy units</button></section>` : ""}
    ${before.length ? `<h2>Buy again</h2><div class="list">${before.map((o) => `<button class="item" data-act="again:${esc(o.ref)}"><i class="sign">${icon(o.again.kind)}</i><span><b>${esc(o.title)}</b><small>${esc([numberFor(o.again), money(o.amount, o.currency)].filter(Boolean).join(" · "))}</small></span>${icon("next")}</button>`).join("")}</div>` : ""}
    ${s.bills ? `<h2>${s.units ? "Pay for more" : "What do you need?"}</h2><div class="tiles3">${s.bills.kinds.map((k) => tile(`bill:${k.kind}`, k.kind, KINDS[k.kind].name)).join("")}${tile("tab:shop", "solar", "Solar and batteries")}</div>` : ""}
    <h2>ENA meters</h2>${state.meters.map(meterCard).join("")}
    <div class="list">${link("add", "Add a meter", "See what's left on your ENA meter", "power")}${link("register", "Register a new ENA meter", "For a meter that has just been installed", "plus")}</div>`;
}

/* ---------------------------------------------------------------- airtime, data, TV, internet, exam PINs */
const billKind = (kind) => onSale().bills?.kinds.find((k) => k.kind === kind);
const ACCOUNTS = {
  phone: ["Phone number", 'type="tel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="0803 000 0000"'],
  card: ["Smartcard or IUC number", 'inputmode="numeric" autocomplete="off" maxlength="20"'],
  smile: ["Smile email or account number", 'autocomplete="off" autocapitalize="off" maxlength="120"'],
  jamb: ["JAMB profile code", 'inputmode="numeric" autocomplete="off" maxlength="14" placeholder="10 digits"'],
};
const AIRTIME = [100, 200, 500, 1000, 2000, 5000];

function bill({ kind }) {
  const k = billKind(kind), b = state.bill;
  if (!k) return power();
  const service = k.services.find((x) => x.id === b.service) ?? (k.services.length > 1 ? null : k.services[0]);
  const type = service?.account ?? k.services[0].account; // the first field to show before a service is chosen
  const other = b.amount && !AIRTIME.includes(b.amount) ? b.amount : "";
  const pick = `<fieldset><legend>${KINDS[kind].ask}</legend><div class="chips">${k.services.map((x) => `<label><input type="radio" name="service" value="${esc(x.id)}"${x.id === service?.id ? " checked" : ""}><span>${esc(x.name)}</span></label>`).join("")}</div></fieldset>`;
  const number = ACCOUNTS[type] ? field("account", ACCOUNTS[type][0], ACCOUNTS[type][1], b.account) : "";
  return `${head(KINDS[kind].name, true)}<form data-form="bill" novalidate>
    ${type === "phone" && kind !== "internet" ? number + pick : pick + number}
    ${kind === "airtime" ? `<fieldset><legend>Amount</legend><div class="chips">${AIRTIME.map((n) => `<label><input type="radio" name="amount" value="${n}"${n === b.amount ? " checked" : ""}><span>₦${n.toLocaleString("en-NG")}</span></label>`).join("")}</div></fieldset>
      ${field("other", "Or another amount (₦)", 'inputmode="numeric" autocomplete="off" placeholder="750"', other)}` : ""}
    ${field("email", "Email for the receipt", 'type="email" autocomplete="email" autocapitalize="off"', b.email ?? state.me.email)}
    ${type === "phone" ? "" : field("phone", "Your phone number", 'type="tel" autocomplete="tel"', b.phone ?? state.me.phone)}
    ${errorBox}<button class="btn" type="submit">${kind === "airtime" ? "Continue" : "See plans and prices"}</button>
    <p class="fine">You check everything before you pay.</p></form>`;
}
/** Keeps what was typed when the form is drawn again for another service. */
function keepBill(form) {
  const f = Object.fromEntries(new FormData(form).entries());
  const typed = Number(String(f.other ?? "").replace(/[₦,\s]/g, ""));
  Object.assign(state.bill, f, { amount: typed || Number(f.amount) || null });
}

function plans({ kind, plans: all, found }) {
  const b = state.bill, only = now().only ?? "All";
  const groups = ["Daily", "Weekly", "Monthly", "Longer", "Other"].filter((g) => all.some((p) => planLength(p.name) === g));
  const choose = kind === "data" && all.length > 8 && groups.length > 1;
  const shown = choose && only !== "All" ? all.filter((p) => planLength(p.name) === only) : all;
  const last = all.find((p) => p.code === b.last);
  const plan = (p, note = "") => `<button class="item" data-act="plan:${esc(p.code)}"><span><b>${esc(p.name)}</b>${note ? `<small>${esc(note)}</small>` : ""}</span><strong>${money(p.kobo)}</strong></button>`;
  const what = billKind(kind)?.services.find((x) => x.id === b.service)?.name ?? "";
  return `${head(`${what} ${kind === "data" ? "data plans" : "plans"}`, true)}
    ${found?.holder ? `<dl class="sheet">${row("Name", found.holder)}${row("Number", b.account)}</dl>` : ""}${errorBox}
    ${found?.renewal ? `<h2>Renew what you have</h2><div class="list"><button class="item" data-act="plan:"><span><b>${esc(found.renewal.name)}</b><small>Keeps the same package</small></span><strong>${money(found.renewal.kobo)}</strong></button></div><h2>Or change package</h2>` : ""}
    ${last ? `<h2>Last time</h2><div class="list">${plan(last)}</div><h2>All plans</h2>` : ""}
    ${choose ? `<div class="chips pick" role="group" aria-label="How long it lasts">${["All", ...groups].map((g) => `<button data-act="only:${g}" aria-pressed="${g === only}">${g}</button>`).join("")}</div>` : ""}
    ${shown.length ? `<div class="list plans">${shown.map((p) => plan(p)).join("")}</div>` : '<section class="empty"><h2>Nothing on sale here now</h2><p>The provider has no plans today. Please try again later.</p></section>'}`;
}

function billreview({ quote }) {
  const b = state.bill;
  const sent = ["airtime", "data"].includes(b.kind);
  return `${head("Check before you pay", true)}<form data-form="paybill"><dl class="sheet">
    ${row("You're buying", quote.title)}${quote.plan ? row("Plan", quote.plan) : ""}${quote.account ? row(sent ? "Phone number" : "Number", quote.account) : ""}${quote.holder ? row("Name", quote.holder) : ""}
    ${row("Price", money(quote.amountKobo))}${row("Service charge", quote.serviceChargeKobo ? money(quote.serviceChargeKobo) : "Free")}${row("Receipt to", b.email)}
    <div class="row total"><dt>You pay</dt><dd>${money(quote.totalKobo)}</dd></div></dl>
    <p class="fine">${sent ? "Check the number. Nobody can take airtime or data back once it is sent." : quote.holder ? "Not the right name? Go back and check the number." : "PINs can't be returned once they are issued."}</p>
    ${errorBox}<button class="btn" type="submit">Pay ${money(quote.totalKobo)}</button>
    <p class="fine">The payment page opens inside the app. We never see your card details.</p></form>`;
}
/** Asks the server for the price of what was chosen, then shows it. */
async function reviewBill(choice) {
  const b = state.bill;
  b.choice = choice;
  go("billreview", { quote: await api("/api/bills/check", { service: b.service, account: b.account, ...choice }) });
}

/* ---------------------------------------------------------------- electricity */
function buy() {
  const s = onSale();
  const b = state.buy;
  // The company used last time; otherwise the customer chooses, because a wrong guess finds the wrong meter.
  const company = b.disco ?? state.orders.find((o) => o.paid && o.again?.kind === "power" && (o.again.disco ? s.discos : s.ena))?.again.disco ?? (s.discos ? "?" : "");
  const amounts = state.shop?.topups?.amounts ?? [];
  const disco = s.discos?.list.find((d) => d.id === company);
  const other = s.anyAmount && !amounts.includes(b.amount) ? b.amount : "";
  return `${head("Buy electricity", true)}<form data-form="review" novalidate>
    ${s.discos ? `<label class="field"><span>Who supplies this meter?</span><select name="disco"><option value="?"${disco || company === "" ? "" : " selected"}>Choose your electricity company</option>${s.discos.list.map((d) => `<option value="${esc(d.id)}"${d === disco ? " selected" : ""}>${esc(d.name)}</option>`).join("")}${s.ena ? `<option value=""${company === "" ? " selected" : ""}>ENA meter</option>` : ""}</select></label>
      <label class="field"${disco ? "" : " hidden"} data-type><span>Meter type</span><select name="type"><option value="prepaid">Prepaid (you get a token)</option><option value="postpaid"${b.type === "postpaid" ? " selected" : ""}>Postpaid (you pay a bill)</option></select></label>` : ""}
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
    ${row("Receipt to", b.email)}<div class="row total"><dt>You pay</dt><dd>${money(quote.totalKobo)}</dd></div></dl>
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
  const s = onSale();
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
  return `${head("All set", true)}<section class="status ok"><i class="sign">${icon("ok")}</i><h2>${esc(title)}</h2><p>${esc(text)}</p></section><button class="btn" data-act="home">Done</button>`;
}

/* ---------------------------------------------------------------- Shop */
const unit = (p) => (state.currency === "USD" ? p.priceUsd * 100 : p.priceNgn * 100);
const product = (id) => state.shop?.products.find((p) => p.id === id);
/** Only the currencies the site can take right now. */
const currencies = () => ["NGN", "USD"].filter((c) => state.shop?.providers?.[c] !== null);
const toggle = () => currencies().length < 2 ? "" : `<div class="seg" role="group" aria-label="Currency">${["NGN", "USD"].map((c) => `<button data-act="currency:${c}" aria-pressed="${state.currency === c}">${c === "NGN" ? "₦ Naira" : "$ Dollars"}</button>`).join("")}</div>`;

/** Products that differ only in size, such as "ENA Lithium Battery 5 kWh", share one card with a size picker. */
const sized = (p) => /^(.+) ([\d.]+) kWh$/.exec(p.name);
function sizesOf(p) {
  const base = sized(p)?.[1];
  const all = base ? state.shop.products.filter((x) => sized(x)?.[1] === base && x.image === p.image) : [];
  return all.length > 2 ? all : [];
}
const sizes = (list, id) => `<div class="sizes" role="group" aria-label="Size in kWh">${list.map((p) =>
  `<button data-act="size:${esc(p.id)}" aria-pressed="${p.id === id}" aria-label="${esc(sized(p)[2])} kWh">${esc(sized(p)[2])}</button>`).join("")}</div>`;
const nameOf = (p) => esc(p.name.replace(" kWh", "\u00a0kWh")); // keeps the size on one line
const priceOf = (p) => (unit(p) ? money(unit(p), state.currency) : "Price on request");

function card(p) {
  const list = sizesOf(p);
  if (!list.length) {
    return `<button class="card good" data-act="product:${esc(p.id)}"><img src="img/${esc(p.image)}.webp" alt="" loading="lazy"><span><b>${esc(p.name)}</b><small>${priceOf(p)}</small></span></button>`;
  }
  const picked = list.find((x) => x.id === state.pick) ?? list[0];
  return `<section class="card family"><button class="show" data-act="product:${esc(picked.id)}"><img src="img/${esc(picked.image)}.webp" alt=""><b>${nameOf(picked)}</b></button>
    <p class="ask">Choose a size <small>in kWh</small></p>${sizes(list, picked.id)}
    <div class="end"><p class="price">${priceOf(picked)}</p><button class="btn" data-act="product:${esc(picked.id)}">See details</button></div></section>`;
}

function shop() {
  const coins = !state.shop || currencies().length < 2 ? "" : `<div class="seg dark" role="group" aria-label="Currency">${[["NGN", "₦", "Naira"], ["USD", "$", "Dollars"]].map(([c, sign, name]) => `<button data-act="currency:${c}" aria-pressed="${state.currency === c}" aria-label="${sign} ${name}">${sign}</button>`).join("")}</div>`;
  const top = `${brand(coins)}<section class="hero"><h1>Power made where you use it</h1><img src="img/hero.webp" alt="An ENA portable power station between solar panels at sunset"></section>`;
  if (!state.shop) return `${top}${state.shopError ? "" : spin("Loading the shop…")}`;
  const groups = [...new Set(state.shop.products.map((p) => p.category))];
  return `${top}${groups.map((g) => {
    const list = state.shop.products.filter((p) => p.category === g && (sizesOf(p)[0] ?? p) === p); // one card for each family
    return `<h2>${esc(g)}</h2><div class="goods${list.length > 1 ? " two" : ""}">${list.map(card).join("")}</div>`;
  }).join("")}`;
}

/** Splits the figures out of a description such as "6,000+ cycles, 95% depth of discharge, 5-year warranty". */
function facts(text) {
  const parts = text.split(/\. (?=[A-Z\d])/);
  const at = parts.findIndex((t) => /cycles/.test(t) && /depth of discharge/.test(t) && /year warranty/.test(t));
  const m = at < 0 ? null : /^([\d,]+\+?) cycles, (\d+%) depth of discharge, (\d+)-year warranty$/.exec(parts[at].replace(/\.$/, ""));
  if (!m) return { text, tiles: [] };
  const rest = parts.filter((_, i) => i !== at).join(". ");
  return { text: /\.$/.test(rest) ? rest : `${rest}.`, tiles: [[m[1], "charge cycles"], [m[2], "depth of discharge"], [`${m[3]} years`, "warranty"]] };
}

function productPage({ id, quantity }) {
  const p = product(id);
  if (!p) return shop();
  const overNaira = state.currency === "NGN" && quantity > p.maxNgnQuantity;
  const list = sizesOf(p), about = facts(p.description);
  const viaPaystack = state.currency === "NGN" && state.shop.providers?.NGN === "paystack" && !overNaira;
  return `<header class="bar"><button class="back" data-act="back" aria-label="Back">${icon("back")}</button><p class="title">Shop</p></header>
    <img class="photo" src="img/${esc(p.image)}.webp" alt="${esc(p.name)}">
    <div class="name"><h1 class="big">${nameOf(p)}</h1><p class="price">${unit(p) ? `${money(unit(p), state.currency)} <small>${esc(p.unit)}, VAT included</small>` : "Price on request"}</p></div>
    ${p.buyable ? toggle() : ""}
    ${list.length ? `<div><p class="ask">Size <small>in kWh</small></p>${sizes(list, p.id)}</div>` : ""}
    ${about.tiles.length ? `<dl class="tiles">${about.tiles.map(([n, t]) => `<div><dd>${esc(n)}</dd><dt>${esc(t)}</dt></div>`).join("")}</dl>` : ""}
    <p>${esc(about.text)}</p>
    <section class="card policy"><h2>Before you buy</h2><ul>${state.shop.policy.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
    <button class="inline" data-act="open:/shop/terms">Delivery and returns in full</button></section>
    <div class="buybar">${!p.buyable ? '<button class="btn" data-act="quote">Ask for a price</button>'
      : `${overNaira ? '<p class="fine">An order this large is charged in US dollars.</p>' : ""}<div class="qty" role="group" aria-label="Quantity"><button data-act="qty:-1" aria-label="One less"${quantity <= 1 ? " disabled" : ""}>−</button><b aria-live="polite">${quantity}</b><button data-act="qty:1" aria-label="One more"${quantity >= state.shop.maxQuantity ? " disabled" : ""}>+</button></div>
      ${viaPaystack ? '<button class="btn" data-act="deliver">Continue</button>'
        : `<form data-form="checkout">${errorBox}<button class="btn" type="submit">Pay ${overNaira ? "in US dollars" : money(unit(p) * quantity, state.currency)}</button></form>`}`}</div>`;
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
  return `${head("Orders")}${state.orders.length ? `<div class="list tall">${state.orders.map((o) =>
    `<button class="item" data-act="order:${esc(o.ref)}"><span><b>${esc(o.title)}</b><small>${o.to ? `${esc(o.to)} · ` : ""}${money(o.amount, o.currency)} · ${esc(new Date(o.at).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }))}</small></span><em class="${o.tone}">${esc(o.label)}</em></button>`).join("")}</div>`
    : `<section class="empty"><i class="sign">${icon("orders")}</i><h2>No orders yet</h2><p>Every payment you start in this app is kept here with its order number, even if the connection drops.</p></section><button class="btn" data-act="tab:shop">Go to the shop</button>`}`;
}

function order({ ref }) {
  const o = state.orders.find((x) => x.ref === ref);
  if (!o) return orders();
  const again = recents([{ ...o, paid: true }], onSale()).length > 0;
  return `${head("Order", true)}<section class="status ${o.tone}"><i class="sign">${icon(o.tone)}</i><h2>${esc(o.heading)}</h2><p>${esc(o.text)}</p>${o.poll ? spin("Checking…") : ""}</section>
    ${o.token ? `<p class="token" aria-label="Token">${esc(groupMeter(o.token))}</p><button class="btn" data-act="copy:${esc(ref)}">Copy the token</button>` : ""}
    ${(o.pins ?? []).map((p, i) => `<p class="token" aria-label="PIN">${esc(p.pin)}</p><button class="btn" data-act="copy:${esc(ref)}:${i}">Copy the PIN</button>${p.serial ? `<dl class="sheet">${row("Serial number", p.serial)}${p.expires ? row("Use before", p.expires) : ""}</dl>` : ""}`).join("")}
    <dl class="sheet">${row("Order number", o.ref)}${row("For", o.title)}${o.plan ? row("Plan", o.plan) : ""}${o.to ? row("Number", o.to) : ""}${o.meter ? row("Meter", groupMeter(o.meter)) : ""}${o.units ? row("Units", `${o.units} kWh`) : ""}${row(o.paid ? "Paid" : "Amount", money(o.amount, o.currency))}</dl>
    ${o.canPay && o.url ? `<button class="btn" data-act="payagain:${esc(ref)}">Open the payment page</button>` : ""}
    ${again && o.paid ? `<button class="btn ghost" data-act="again:${esc(ref)}">Buy again</button>` : ""}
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
  if (result.bill) o.pins = result.bill.pins;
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
  return `${head("Help")}<div class="list">${link("write:support", "Write to us", "We reply by email within one working day", "help")}
    <a class="item" href="tel:+2348179189600"><i class="sign">${icon("call")}</i><span><b>Call Enapoint</b><small>+234 817 918 9600</small></span>${icon("next")}</a>
    <a class="item" href="mailto:info@enapoint.com"><i class="sign">${icon("mail")}</i><span><b>Email</b><small>info@enapoint.com</small></span>${icon("next")}</a></div>
    <h2>Common questions</h2><div class="list">
    <details><summary>I paid and nothing happened</summary><p>Open Orders and tap the payment. If it says Waiting, your payment is safe and you don't need to pay again. Tap Get help and we'll trace it with the order number.</p></details>
    <details><summary>Which meters work here?</summary><p>${unitsOn() ? "ENA prepaid meters that are connected to our network." : "You can save and check ENA prepaid meters that are connected to our network. This app doesn't sell electricity units."}${onSale().discos ? " You can also buy tokens for the electricity companies listed when you buy." : unitsOn() ? " This app can't sell tokens for other companies' meters." : ""}</p></details>
    ${onSale().bills ? "<details><summary>I sent airtime or data to the wrong number</summary><p>Airtime, data and PINs can't be taken back once they are sent, so check the number on the last page before you pay.</p></details>" : ""}
    <details><summary>Do I need an account?</summary><p>No. Your meters, details and orders are kept on this phone only.</p></details>
    ${onSale().bills || onSale().discos ? "<details><summary>What if my token or bill never comes?</summary><p>We ask the supplier first. If nothing was sold, our team approves a refund of the full amount to the way you paid. After that it can take up to 10 working days to show in your account.</p></details>" : ""}
    <details><summary>Can I get a refund on a product?</summary><p>No refunds, but faulty, damaged or wrong items are replaced.</p></details></div>
    <h2>Your data</h2><div class="list">${link("open:/privacy", "Privacy policy", "", "lock")}${link("open:/shop/terms", "Delivery and returns", "", "truck")}${link("write:delete", "Ask us to delete my data", "For details we hold about you", "bin")}</div>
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

const PAGES = { power, buy, review, bill, plans, billreview, add, meter, register, done, shop, product: productPage, deliver, orders, order, help, write, helpfor };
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
  bill: (kind) => {
    const k = billKind(kind), phone = k.services[0].account === "phone" ? state.me.phone ?? "" : "";
    const name = networkOf(phone);
    state.bill = { kind, account: phone, service: name && k.services.find((x) => x.name.startsWith(name))?.id, amount: null };
    go("bill", { kind });
  },
  again: (ref) => {
    const a = state.orders.find((o) => o.ref === ref).again;
    if (a.kind === "power") { state.buy = { ...a }; go("buy"); }
    else { state.bill = { kind: a.kind, service: a.service, account: a.account, amount: a.amount, last: a.plan }; go("bill", { kind: a.kind }); }
  },
  only: (g) => { now().only = g; const y = scrollY; draw(); scrollTo(0, y); },
  plan: async (code, el) => {
    if (state.asking) return; // one tap, one question
    state.asking = true;
    el.classList.add("asking");
    fail(view, "");
    const page = now();
    try { await reviewBill(code ? { plan: code } : { renew: true }); }
    catch (e) { if (now() === page) fail(view, e instanceof ApiError ? e.message : "Something went wrong. Please try again."); }
    el.classList.remove("asking");
    state.asking = false;
  },
  copy: async (what, el) => {
    const [ref, i] = what.split(":"), o = state.orders.find((x) => x.ref === ref);
    try { await navigator.clipboard.writeText(i ? o.pins[i].pin : o.token.replace(/\D/g, "")); el.textContent = "Copied"; }
    catch { el.textContent = "Press and hold the number to copy it"; }
  },
  buyfor: (n) => { state.buy = { ...state.buy, meterNumber: n, disco: "" }; go("buy"); },
  meter: (n) => { if (now().name !== "meter") go("meter", { number: n }); },
  refresh: async (n) => { delete state.live[n]; draw(); },
  register: () => go("register", { number: now().number }),
  retry: async () => { await loadShop(); state.live = {}; draw(); },
  currency: async (c) => { state.currency = c; await store.set("currency", c); draw(); },
  product: (id) => go("product", { id, quantity: 1 }),
  size: (id) => { state.pick = id; if (now().name === "product") now().id = id; draw(); },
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
    Object.assign(state, { meters: [], orders: [], me: {}, live: {}, buy: { amount: 5000 }, bill: {} });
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
  if (el.name === "disco") $("[data-type]").hidden = !el.value || el.value === "?";
  if (el.name === "service" && ["internet", "exam"].includes(now().kind)) { keepBill(el.form); draw(); } // each asks for a different number
  if (el.name === "amount") { const o = $("[name=other]"); if (o) o.value = ""; }
  if (el.dataset.remind) {
    const m = state.meters.find((x) => x.number === el.dataset.remind);
    const ok = await setReminder(m.id, m.label || "your meter", el.checked);
    if (!ok) { el.checked = false; fail(view, `Notifications are off for ENA Point. Turn them on in the ${PHONE === "Android" ? "phone" : "iPhone"}'s Settings.`); }
    m.remind = el.checked;
    await saveMeters();
  }
});
document.addEventListener("input", (e) => {
  if (e.target.name === "account" && ["airtime", "data"].includes(now().kind)) {
    const name = networkOf(e.target.value);
    const k = name && billKind(now().kind).services.find((x) => x.name.startsWith(name));
    if (k) e.target.form.querySelector(`[value="${k.id}"]`).checked = true;
  }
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
    if (f.disco === "?") throw new ApiError("Choose who supplies this meter. The company's name is on your meter card or last receipt.");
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
    const again = { kind: "power", disco: b.disco, type: b.type, meterNumber: b.meterNumber, amount: b.amount };
    await startOrder({ again, ref: r.reference, title: b.type === "postpaid" && b.disco ? `${quote.supplier} bill` : `${quote.supplier} units`, meter: b.meterNumber, amount: quote.totalKobo, currency: "NGN" }, r.authorizationUrl);
  },
  async bill(f) {
    const { kind } = now(), b = state.bill;
    keepBill($("form", view));
    const service = billKind(kind)?.services.find((x) => x.id === f.service);
    if (!service) throw new ApiError(kind === "airtime" || kind === "data" ? "Choose the network." : "Choose one first.");
    b.account = service.account === "none" ? "" : String(f.account ?? "").trim();
    if (service.account === "phone" && !phoneNumber(b.account)) throw new ApiError("Enter a Nigerian phone number, such as 0803 000 0000.");
    if (service.account !== "none" && !b.account) throw new ApiError(`Enter the ${service.account === "card" ? "smartcard or IUC number" : service.account === "jamb" ? "JAMB profile code" : "Smile email or account number"}.`);
    if (service.account === "phone") b.phone = b.account = phoneNumber(b.account);
    if (!validEmail(f.email)) throw new ApiError("Please enter a valid email address for your receipt.");
    if (!phoneNumber(b.phone)) throw new ApiError("Please enter your phone number, such as 0803 000 0000.");
    b.email = f.email.trim();
    // Airtime is often for somebody else, so that number is only kept as "mine" when there is none yet.
    await rememberMe({ email: b.email, ...(service.account !== "phone" || !state.me.phone ? { phone: b.phone } : {}) });
    if (kind === "airtime") {
      if (!Number.isInteger(b.amount) || b.amount <= 0) throw new ApiError("Choose an amount, or type one in whole naira.");
      return reviewBill({ amountNaira: b.amount });
    }
    const [list, found] = await Promise.all([
      api(`/api/bills/plans?service=${encodeURIComponent(service.id)}`),
      kind === "tv" ? api("/api/bills/check", { service: service.id, account: b.account, find: true }) : null,
    ]);
    go("plans", { kind, plans: list.plans, found });
  },
  async paybill() {
    const b = state.bill, { quote } = now();
    const r = await api("/api/bills/initialize", { service: b.service, account: b.account, email: b.email, phone: b.phone, totalKobo: quote.totalKobo, ...b.choice });
    const again = { kind: b.kind, service: b.service, account: b.account, plan: b.choice.plan, amount: b.choice.amountNaira };
    await startOrder({ again, ref: r.reference, title: quote.title, plan: quote.plan, to: quote.account, amount: quote.totalKobo, currency: "NGN" }, r.authorizationUrl);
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
    const r = await api("/api/contact", { topic: l.topic, name: f.name, email: f.email, message: `${f.message}\n\nSent from the ENA Point ${PHONE} app.` });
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
onBack(() => {
  if (state.stack.length > 1) back();
  else if (state.tab !== homeTab()) tab(homeTab());
  else return false;
  return true;
});
onKeyboard((open) => document.documentElement.classList.toggle("typing", open));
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
