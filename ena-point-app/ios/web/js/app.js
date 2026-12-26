import { PHONE, SITE, ApiError, api, clearReminders, closePage, isNative, onBack, onKeyboard, onResume, openPage, payUrl, setReminder, shareText, store } from "./native.js";
import { SELLS_UNITS } from "./version.js";
import { LOW_KWH, ago, amountOf, cleanMeter, esc, groupMeter, kwh, merge, money, networkOf, orderState, phoneNumber, placeKey, places as placesOf, planLength, recents, sales, validEmail, validMeter, withCommas } from "./logic.js";

const $ = (s, el = document) => el.querySelector(s);
const view = $("#view");

const state = {
  shop: null, shopError: "", live: {}, meters: [], places: [], hidden: [], place: "", orders: [], me: {}, account: {}, invite: "", tap: {}, fromWallet: false,
  tab: "power", stack: [{ name: "power" }], buy: { amount: 5000 }, bill: {}, asking: false, busy: 0, polling: 0,
};
const now = () => state.stack[state.stack.length - 1];

/* ---------------------------------------------------------------- pieces */
const ICONS = {
  power: '<path d="M13 3 5 13.5h6L10 21l9-11h-6.2z"/>',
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
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.7 1.7M17 17l1.7 1.7M18.7 5.3 17 7M7 17l-1.7 1.7"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  down: '<path d="m6 9.5 6 6 6-6"/>',
  copy: '<path d="M8.5 8.5h11v11h-11zM15.5 8.5v-4h-11v11h4"/>',
  share: '<path d="M12 15V3.5M7.5 8 12 3.5 16.5 8M5 12v8h14v-8"/>',
  wallet: '<path d="M4 7.5h15a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18V6.5A2 2 0 0 1 5.5 4.5H17v3M16.5 13.5v.1"/>',
  person: '<circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.5c1-4 4-6 7.5-6s6.5 2 7.5 6"/>',
  gift: '<path d="M4 11h16v9.5H4zM3 7.5h18V11H3zM12 7.5v13M12 7.5C9 7.5 7 6.5 7 5s3.5-2.5 5 2.5c1.5-5 5-4 5-2.5s-2 2.5-5 2.5z"/>',
  shield: '<path d="M12 3 5 5.5v6c0 4.5 3 7.7 7 9.5 4-1.8 7-5 7-9.5v-6zM8.8 12l2.3 2.3 4.2-4.6"/>',
};
const icon = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
/** The four tabs carry the ENA name; pages opened from them carry a back button, then their own title. */
const brand = (extra = "") => `<header class="bar"><img src="img/mark.svg" alt="" width="30" height="31"><p class="word"><b>ENA</b> Point</p>${extra}</header>`;
const backBar = `<header class="bar"><button class="back" data-act="back" aria-label="Back">${icon("back")}</button></header>`;
const head = (title, back) => `${back ? backBar : brand()}<h1 class="big">${esc(title)}</h1>`;
/** The meter that is being paid for: the company's initials, whose meter it is, and its number. */
const initials = (name) => (name.startsWith("ENA") ? "ENA" : name.replace(/\(.*/, "").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join(""));
const who = (company, title, sub) => `<i class="badge" aria-hidden="true">${esc(initials(company))}</i><span><b>${esc(title)}</b><small>${esc(sub)}</small></span>`;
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
  const buttons = [...form.querySelectorAll("[type=submit]")];
  if (buttons[0].disabled) return;
  const button = (state.fromWallet && buttons[1]) || buttons[0], before = button.innerHTML;
  for (const b of buttons) b.disabled = true;
  button.textContent = label;
  state.busy++;
  fail(form, "");
  try { await work(); } catch (e) {
    if (!(e instanceof ApiError)) console.error(e);
    fail(form, e instanceof ApiError ? e.message : "Something went wrong. Please try again.");
  }
  state.busy--;
  for (const b of buttons) b.disabled = false;
  button.innerHTML = before;
}

/** Shows fresh data, but never over a form somebody is filling in or waiting for. */
function redrawIfFree() {
  if (!state.busy && document.activeElement?.name !== "amount" && ["power", "meter", "order", "orders", "shop"].includes(now().name)) draw();
}
/** Whether the page is still as it was when a question was sent. Going away and back, or choosing something else, draws it again. */
function samePage() { const top = view.firstElementChild; return () => top.isConnected; }

/* ---------------------------------------------------------------- moving around */
function go(name, params = {}) { state.stack.push({ name, ...params }); draw(true); }
function back() { if (state.stack.length > 1) state.stack.pop(); draw(true); }
function tab(name) { state.tab = name; state.stack = [{ name }]; draw(true); }

/** Leads with electricity and bills once the server sells them, and with the products until then. */
const onSale = () => sales(SELLS_UNITS && state.shop);
const unitsOn = () => onSale().any;
const homeTab = () => (unitsOn() || state.meters.length ? "power" : "shop");
const tabs = () => {
  const meters = ["power", unitsOn() ? "Home" : "Meters"], shop = ["shop", "Products"];
  return [...(unitsOn() ? [meters, shop] : [shop, meters]), ["orders", "Orders"], ["help", "Help"]];
};

function draw(moved) {
  state.polling++; // any older polling stops here
  const page = now();
  view.innerHTML = PAGES[page.name](page);
  view.className = `page-${page.name}${moved ? " in" : ""}`;
  $("#tabs").innerHTML = tabs()
    .map(([id, label]) => `<button data-act="tab:${id}"${state.tab === id ? ' aria-current="page"' : ""}>${icon({ Home: "home", Products: "sun" }[label] ?? id)}<span>${label}</span></button>`).join("");
  if (moved) { scrollTo(0, 0); view.focus({ preventScroll: true }); }
  AFTER[page.name]?.(page);
}

/* ---------------------------------------------------------------- data */
let opened = "", waits = [], again = 0;
async function loadShop(first = true) {
  clearTimeout(again);
  if (first) waits = [3, 6, 12, 24, 48]; // seconds
  try {
    state.shop = await api("/api/shop");
    state.shopError = "";
  } catch (e) {
    state.shopError = e.message;
    // No internet yet, as when a phone has just been switched on: look again without being asked.
    if (e.status === 0 && waits.length) again = setTimeout(async () => { await loadShop(false); if (!state.shopError) shopArrived(); }, waits.shift() * 1000);
  }
  const box = $("#notice");
  box.hidden = !state.shopError;
  box.innerHTML = state.shopError ? `<span>${esc(state.shopError)}</span><button data-act="retry">Try again</button>` : "";
}
/** The shop came in after the first try: show it, on the page the app would have opened on if nobody has moved. */
function shopArrived() {
  state.live = {};
  const home = homeTab();
  if (state.stack.length === 1 && state.tab === opened && home !== opened) { opened = home; tab(home); } else redrawIfFree();
  syncAccount();
}
async function loadLive(number) {
  try { state.live[number] = { ...(await api(`/api/meters/${encodeURIComponent(number)}/live`)).live, at: Date.now() }; }
  catch (e) { state.live[number] = { error: e.message, status: e.status, at: Date.now() }; }
}
const saveMeters = () => { changed(); return store.set("meters", state.meters); };
const savePlaces = () => { changed(); return store.set("places", state.places); };
const saveOrders = () => store.set("orders", state.orders.slice(0, 200));
async function rememberMe(form) {
  for (const k of ["name", "email", "phone"]) if (form[k]) state.me[k] = form[k].trim();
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
    ${state.meters.length ? "" : `<section class="empty">${METER}<h2>See what's left before it runs out</h2><p>Add your ENA meter to see its balance here. No account needed.</p></section>`}
    <button class="btn${state.meters.length ? " ghost" : ""}" data-act="add">Add a meter</button>
    <div class="list">${link("register", "Register a new ENA meter", "For a meter that has just been installed", "plus")}</div>`;
}

const KINDS = {
  airtime: { name: "Airtime", ask: "Network" }, data: { name: "Data", ask: "Network" }, tv: { name: "TV", ask: "Which TV?" },
  internet: { name: "Internet", ask: "Provider" }, exam: { name: "Exam PINs", ask: "Which PIN?" },
};

/** Meters paid for or saved on this phone, and the one the home page is set to. */
const places = () => placesOf(state, onSale());
const currentPlace = () => { const all = places(); return all.find((p) => p.key === state.place) ?? all[0]; };
/** Sets the home page to a meter, even one that was removed from the list. */
function choosePlace(key) { pin(key); hidePlace(key, false); }
/** The meter this phone is set to stays the same after a restart, and when the account brings others. */
function pin(key = currentPlace()?.key ?? "") { if (state.place !== key) { state.place = key; store.set("place", key); } }
function hidePlace(key, hide = true) {
  state.hidden = state.hidden.filter((k) => k !== key).concat(hide ? key : []);
  changed();
  return store.set("hidden", state.hidden);
}
/** Puts a meter first, so the app opens on it next time. */
async function usedPlace({ disco, type, meterNumber: number, label }) {
  const place = { disco, type, number, label }, key = placeKey(place);
  choosePlace(key);
  state.places = [place, ...state.places.filter((p) => placeKey(p) !== key)].slice(0, 20);
  await savePlaces();
}
const placeRow = (p) => who(p.supplier, p.label || p.supplier, `${p.label ? `${p.supplier}, ` : ""}meter ending ${p.number.slice(-4)}`);

/** Electricity first, with the amount already on the page, then everything else. */
function home(s) {
  const before = recents(state.orders, s).filter((o) => o.again.kind !== "power"); // a meter is remembered above
  const last = state.orders[0];
  const tile = (act, sign, name) => `<button class="tile" data-act="${act}">${icon(sign)}<span>${name}</span></button>`;
  return `${brand()}${s.units ? amountForm(s) : ""}
    ${s.bills ? `<h2>${s.units ? "Pay for something else" : "What do you need?"}</h2><div class="tiles3">${s.bills.kinds.map((k) => tile(`bill:${k.kind}`, k.kind, KINDS[k.kind].name)).join("")}</div>` : ""}
    ${last ? `<div class="list"><button class="item latest" data-act="order:${esc(last.ref)}"><i class="sign ${last.tone}">${icon(last.tone)}</i><span><b>${esc(last.label)}</b><small>${esc(`${money(last.amount, last.currency)} · ${last.title}`)}</small></span><u>View</u></button></div>` : ""}
    ${wallet() ? `<div class="list">${walletLink()}</div>` : ""}${inviteLink()}
    ${before.length ? `<h2>Buy again</h2><div class="list">${before.map((o) => `<button class="item" data-act="again:${esc(o.ref)}"><i class="sign">${icon(o.again.kind)}</i><span><b>${esc(o.title)}</b><small>${esc([o.again.account, money(o.amount, o.currency)].filter(Boolean).join(" · "))}</small></span>${icon("next")}</button>`).join("")}</div>` : ""}
    ${advert()}
    <h2>ENA meters</h2>${state.meters.map(meterCard).join("")}
    <div class="list">${link("add", "Add a meter", "See what's left on your ENA meter", "power")}${link("register", "Register a new ENA meter", "For a meter that has just been installed", "plus")}</div>`;
}
function amountForm(s) {
  const p = currentPlace(), text = withCommas(state.buy.amount || "");
  return `<form data-form="amount" class="need" novalidate><input type="hidden" name="place" value="${esc(p?.key)}"><h1 class="big">How much power do you need?</h1>
    <button type="button" class="who" data-act="${p ? "places" : "newplace"}">${p ? placeRow(p) : `<i class="badge">${icon("plus")}</i><span><b>Add your meter</b><small>${s.discos ? "Prepaid or postpaid" : "An ENA prepaid meter"}</small></span>`}${icon(p ? "down" : "next")}</button>
    <label class="amount${text.length > 6 ? " long" : ""}"><span aria-hidden="true">₦</span><input name="amount" aria-label="Amount in naira" inputmode="numeric" autocomplete="off" maxlength="11" placeholder="0" value="${text}"${s.anyAmount ? "" : " readonly"}></label>
    <div class="presets" role="group" aria-label="Quick amounts">${(state.shop?.topups?.amounts ?? []).map((n) => `<button type="button" data-act="amount:${n}" aria-pressed="${n === state.buy.amount}" aria-label="₦${withCommas(n)}">${withCommas(n)}</button>`).join("")}</div>
    ${errorBox}<button class="btn" type="submit">Continue</button><p class="fine mid">Pay for units directly. ${state.shop?.wallet ? "You never need a wallet." : "No wallet to fund."}</p></form>`;
}
/** `kobo` keeps ".00" on the screen while it is typed. Dropping the dot would turn 5000.00 into 500,000. */
function setAmount(n, kobo = "") {
  state.buy.amount = n;
  const box = $(".amount"), input = $("input", box);
  input.value = withCommas(n || "") + kobo;
  box.classList.toggle("long", input.value.length > 6);
  document.querySelectorAll(".presets button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.act === `amount:${n}`));
}
function placesPage() {
  const picked = currentPlace();
  return `${head("Which meter?", true)}<div class="list">${places().map((p) => `<div class="item"><button class="pickrow" data-act="place:${esc(p.key)}">${placeRow(p)}${p.key === picked.key ? `<i class="ok">${icon("ok")}</i>` : ""}</button><button class="remove" data-act="dropplace:${esc(p.key)}" aria-label="Remove ${esc(p.label || `meter ending ${p.number.slice(-4)}`)}">${icon("bin")}</button></div>`).join("")}</div>
    <button class="btn ghost" data-act="newplace">Add another meter</button>`;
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

/* ---------------------------------------------------------------- Refer & Earn: a discount on the service charge, never money */
const inviting = () => state.shop?.invites;
const off = () => money(inviting().savingKobo);
/** What the customer pays. The server's total is before any discount. */
const toPay = (quote) => quote.totalKobo - (quote.savingKobo ?? 0);
const savingRow = (quote) => (quote.savingKobo ? row(quote.savingWhy === "friend" ? "First purchase discount" : "Invite discount", `−${money(quote.savingKobo)}`) : "");
/** Purchases that make somebody a customer. */
const COUNTS = ["power", "tv"];
const newHere = () => !state.orders.some((o) => o.paid && !o.returned && COUNTS.includes(o.again?.kind));
/** What a price question carries besides the purchase: the friend's code, and who is asking. */
const inviteOf = (kind) => (inviting() && state.invite && COUNTS.includes(kind) && newHere() ? { invite: state.invite } : {});
const asker = () => (inviting() && signedIn() ? state.account.key : undefined);
/** What was shown on the last page, so the server charges that or nothing. */
const shown = (quote, kind) => ({ totalKobo: quote.totalKobo, ...(quote.savingKobo ? { savingKobo: quote.savingKobo, ...inviteOf(kind) } : {}) });
const askInvite = (quote, kind) => {
  if (!inviting() || quote.savingKobo) return "";
  const problem = quote.inviteProblem ? `<p class="fine">${esc(quote.inviteProblem)}</p>` : "";
  return problem + (newHere() && COUNTS.includes(kind) && quote.serviceChargeKobo >= inviting().savingKobo ? '<button type="button" class="plain" data-act="invited">Have an invite code?</button>' : "");
};
const inviteLink = () => (inviting() ? `<div class="list">${link("invites", `Give ${off()}, get ${off()}`, "Invite a friend to ENA Point", "gift")}</div>` : "");

/** The friend types the code here, from the last page before paying. */
function invited() {
  return `${head("Your invite code", true)}<form data-form="invited" novalidate><p>It takes ${off()} off your first purchase of electricity or TV, from ₦${withCommas(inviting().minNaira)}.</p>
    ${field("invite", "Invite code", 'autocomplete="off" autocapitalize="characters" maxlength="12"', state.invite)}
    ${errorBox}<button class="btn" type="submit">Use the code</button></form>`;
}
function invites({ mine, error }) {
  if (!inviting()) return help();
  const how = `<p>A friend buys electricity or TV of ₦${withCommas(inviting().minNaira)} or more for the first time, with your code. They get ${off()} off. You get ${off()} off your next purchase that has a service charge.</p>`;
  const rules = `<h2>Good to know</h2><div class="list"><details><summary>When do I get mine?</summary><p>Three days after your friend's purchase is delivered. It then comes off your price by itself, while you're signed in.</p></details>
    <details><summary>What doesn't count?</summary><p>Airtime, data, internet and exam PINs, a friend who has bought here before, and a friend who shares your meter, phone number, email or card. A payment that is sent back or disputed doesn't count either.</p></details>
    <details><summary>How many friends can I invite?</summary><p>You can earn up to 20 discounts in 30 days. They're discounts, so they can't be paid out as money.</p></details></div>`;
  const top = head(`Give ${off()}, get ${off()}`, true);
  if (!signedIn()) return `${top}${how}<button class="btn" data-act="joinin">Sign in to get your code</button><p class="fine mid">An email code, no password. You can keep buying without an account.</p>${rules}`;
  return `${top}${how}${mine ? `<div class="token"><p aria-label="Your invite code">${esc(mine.code)}</p><small>Your invite code</small></div>
    <button class="btn" data-act="sendcode">${icon("share")}Share your code</button>
    <dl class="sheet">${row("Ready to use", mine.ready ? `${mine.ready} × ${off()}` : "None yet")}${row("On the way", mine.waiting ? `${mine.waiting} × ${off()}` : "None yet")}</dl>` : error ? `<p class="error" role="alert">${esc(error)}</p><button class="btn ghost" data-act="invitesagain">Try again</button>` : spin("Getting your code…")}${rules}`;
}
async function loadInvites(page) {
  if (!signedIn() || !inviting() || page.mine || page.error) return;
  try { page.mine = await api("/api/invites", null, state.account.key); }
  catch (e) { if (e.status === 401) await lapse(); page.error = e.message; }
  if (now() === page) draw();
}

/* ---------------------------------------------------------------- the wallet: optional, and the money can always be taken back */
const wallet = () => (signedIn() && (state.shop?.wallet || state.account.wallet?.used) ? { kobo: 0, ...state.account.wallet } : null);
const walletLink = () => (wallet() ? link("wallet", "Wallet", money(wallet().kobo), "wallet") : state.shop?.wallet ? link("wallet", "Wallet", "Optional. Add money once, pay with one tap", "wallet") : "");
const TOPUPS = [2000, 5000, 10000, 20000];
const LINES = { topup: "Added", spend: "Paid", refund: "Refund", withdraw: "Sent back to you", return: "Returned to your wallet", reversed: "Taken back by your bank or card" };

function walletPage({ held, error }) {
  const w = state.shop?.wallet, top = head("Wallet", true);
  if (!signedIn()) {
    return w ? `${top}<p>Add money once, then pay for power and bills with one tap. You never need a wallet: you can always pay by card, transfer or USSD.</p>
      <button class="btn" data-act="walletin">Sign in to use a wallet</button><p class="fine mid">An email code, no password.</p>` : help();
  }
  if (!held) return `${top}${error ? `<p class="error" role="alert">${esc(error)}</p><button class="btn ghost" data-act="walletagain">Try again</button>` : spin("Getting your balance…")}`;
  return `${top}<section class="youhave"><p>You have</p><b class="big">${money(held.balanceKobo)}</b></section>
    ${held.frozen ? '<p class="error" role="alert">We\'re checking a payment into this wallet, so nothing can leave it right now. Your money is still here. Write to us from Help.</p>' : ""}
    ${held.leavingKobo ? `<p class="promise">${icon("wait")}<span><b>${money(held.leavingKobo)} is going back to you.</b> Our team approves it first. It can take up to 10 working days to show in your account.</span></p>` : ""}
    ${w && !held.frozen ? '<button class="btn" data-act="addmoney">Add money</button>' : ""}
    ${held.balanceKobo && !held.frozen ? '<button class="btn ghost" data-act="takeout">Send it back to me</button>' : ""}
    ${w ? "" : '<p class="fine">Adding money and paying from the wallet are switched off right now. You can still send your money back to yourself.</p>'}
    ${held.entries.length ? `<h2>What happened</h2><div class="list">${held.entries.map((e) => `<div class="item"><span><b>${esc(LINES[e.kind])}${e.name && e.kind !== "topup" ? `: ${esc(e.name)}` : ""}</b><small>${esc(new Date(e.at).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }))} · ${esc(e.reference)}</small></span><strong>${e.kobo > 0 ? "+" : "−"}${money(Math.abs(e.kobo))}</strong></div>`).join("")}</div>` : ""}`;
}
async function loadWallet(page) {
  if (!signedIn() || page.held || page.error) return;
  const { key } = state.account;
  try {
    page.held = await api("/api/wallet", null, key);
    if (state.account.key === key) await keepBalance({ kobo: page.held.balanceKobo, frozen: page.held.frozen, used: state.account.wallet?.used || page.held.entries.length > 0 });
  } catch (e) { if (e.status === 401 && state.account.key === key) await lapse(); page.error = e.message; }
  if (now() === page) draw();
}
const keepBalance = (w) => { state.account.wallet = w; return store.set("account", state.account); };
/** After money moved, so the next price shows what is left. */
async function freshBalance() {
  const { key } = state.account;
  try { const h = await api("/api/wallet", null, key); if (key && state.account.key === key) await keepBalance({ kobo: h.balanceKobo, frozen: h.frozen, used: true }); } catch { /* shown again next time */ }
}

function addmoney() {
  const w = state.shop?.wallet;
  if (!w || !signedIn()) return help();
  return `${head("Add money", true)}<form data-form="addmoney" novalidate>
    <fieldset><legend>Amount</legend><div class="chips">${TOPUPS.map((n) => `<label><input type="radio" name="amount" value="${n}"><span>₦${withCommas(n)}</span></label>`).join("")}</div></fieldset>
    ${field("other", "Or another amount (₦)", 'inputmode="numeric" autocomplete="off" maxlength="9"')}
    ${errorBox}<button class="btn" type="submit">Continue</button>
    <p class="fine">From ₦${withCommas(w.minNaira)} to ₦${withCommas(w.maxNaira)} at a time. A wallet holds up to ₦${withCommas(w.holdNaira)}. It's free, and you can send the money back to yourself at any time.</p></form>`;
}
function takeout({ kobo }) {
  return `${head(`Send ${money(kobo)} back to you`, true)}<form data-form="takeout" novalidate>
    <p>All the money in your wallet goes back to the card or bank account you added it from. ENA takes no fee.</p>
    <p>Our team approves it first. It can then take up to 10 working days to show in your account.</p>
    <p>To make sure it's you, we email a code to <b>${esc(state.account.email)}</b>.</p>
    ${errorBox}<button class="btn" type="submit">Email me a code</button></form>`;
}
function takecode({ kobo, note }) {
  return `${head("Enter the code", true)}<form data-form="takecode" novalidate><p>${note ? `${esc(note)} It went to` : "We sent it to"} <b>${esc(state.account.email)}</b>. It works for 10 minutes. If you don't see it, look in your spam folder.</p>
    ${field("code", "6-digit code", 'class="number" inputmode="numeric" autocomplete="one-time-code" maxlength="9"')}
    ${errorBox}<button class="btn" type="submit">Send ${money(kobo)} back to me</button></form>`;
}
/**
 * One purchase from the wallet has one tap number. It is kept until the server has answered, also after a restart,
 * so trying again after a lost connection can't pay twice.
 */
async function tapFor(purchase) {
  const what = JSON.stringify(purchase), t = state.tap;
  if (t.what !== what) state.tap = { what, id: crypto.randomUUID?.() ?? [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, "0")).join("") };
  await store.set("tap", state.tap);
  return state.tap.id;
}
const answered = () => { state.tap = {}; return store.set("tap", state.tap); };
const DEFINITE = [400, 403, 404, 409];
/** An earlier wallet payment never got its answer. Before paying for something else, find out what became of it. */
async function lastTap(purchase) {
  const { id, what } = state.tap;
  if (!id || !signedIn() || (state.fromWallet && what === JSON.stringify(purchase))) return;
  const { path, body } = JSON.parse(what);
  try { await api(path, { ...body, from: "wallet", tap: id, check: true }, state.account.key); }
  catch (e) {
    if (DEFINITE.includes(e.status)) return answered();
    if (e.status === 401) {
      await lapse();
      if (state.fromWallet) throw e;
      return; // signed out: they can still pay by card
    }
    throw new ApiError("We're still finding out if your last wallet payment went through. Please try again in a moment.", 0);
  }
  await answered();
  syncAccount();
  throw new ApiError("Your last payment did go through. You'll find it in Orders. If you want to pay for this one too, tap again.", 0);
}
/** Sends the purchase, from the wallet or to the payment page, and opens its order. */
async function buyNow(path, body, order, total) {
  await lastTap({ path, body, total });
  const signed = signedIn();
  if (!state.fromWallet) {
    const r = await api(path, body, state.shop?.wallet || inviting() ? state.account.key : undefined);
    return startOrder({ ...order, signed, ref: r.reference }, r.authorizationUrl);
  }
  const tap = await tapFor({ path, body, total });
  let r;
  try { r = await api(path, { ...body, from: "wallet", tap, payKobo: total }, state.account.key); }
  catch (e) {
    if (e.status === 401) await lapse();
    if (DEFINITE.includes(e.status)) await answered();
    if (e.status && e.status < 500) throw e;
    throw new ApiError("We didn't get an answer, so we don't know yet if this was paid. Tap Pay from wallet again: it can't be paid twice.", 0);
  }
  await answered();
  await openOrder({ ...order, signed, ref: r.reference, at: Date.parse(r.at) || Date.now() }, { status: "paid", [order.again.kind === "power" ? "disco" : "bill"]: { wallet: true, state: "queued", name: order.title } });
  freshBalance();
}

/** The last page before the payment page: the total first, then what makes it up. */
const payPage = (form, total, body, promise, canWallet = true) => `${backBar}<form data-form="${form}"><h1 class="youpay">You pay <b><span>₦</span>${money(total).slice(1)}</b></h1>${body}
    ${promise ? `<p class="promise">${icon("shield")}<span><b>${promise}</b> Our team approves it and it goes back to the way you paid.</span></p>` : ""}
    <div class="paybar">${errorBox}<button class="btn" type="submit">Pay ${money(total)}</button>
    ${canWallet && state.shop?.wallet && wallet() && !wallet().frozen && wallet().kobo >= total ? `<button class="btn ghost" type="submit" name="from" value="wallet">${icon("wallet")}Pay from wallet (${money(wallet().kobo)})</button>` : ""}
    <p class="fine mid">${state.shop?.providers?.NGN === "paystack" ? "Card, transfer or USSD on Paystack's page. " : "The payment page opens inside the app. "}We never see your card details.</p></div></form>`;

function billreview({ quote, bill: b }) {
  const sent = ["airtime", "data"].includes(b.kind);
  return payPage("paybill", toPay(quote), `<dl class="sheet">
    ${row("You're buying", quote.title)}${quote.plan ? row("Plan", quote.plan) : ""}${quote.account ? row(sent ? "Phone number" : "Number", quote.account) : ""}${quote.holder ? row("Name", quote.holder) : ""}
    ${row("Price", money(quote.amountKobo))}${row("Service charge", quote.serviceChargeKobo ? money(quote.serviceChargeKobo) : "Free")}${savingRow(quote)}${row("Receipt to", b.email)}</dl>${askInvite(quote, b.kind)}
    <p class="fine">${sent ? "Check the number. Nobody can take airtime or data back once it is sent." : quote.holder ? "Not the right name? Go back and check the number." : "PINs can't be returned once they are issued."}</p>`,
  "If we can't deliver this, you get a full refund.");
}
/** Asks the server for the price of what was chosen, then shows it. */
async function reviewBill(choice) {
  const same = samePage(), b = { ...state.bill, choice }; // a copy: what is paid for is what this price is for
  const quote = await askBill(b);
  if (same()) go("billreview", { quote, bill: b });
}
const askBill = ({ choice, ...b }) => api("/api/bills/check", { service: b.service, account: b.account, ...choice, ...(inviting() ? { email: b.email, phone: b.phone, ...inviteOf(b.kind) } : {}) }, asker());

/* ---------------------------------------------------------------- electricity */
/** "Ikeja" for "Ikeja Electric": short enough for a button. The full name is read out and shown before paying. */
const shortName = (name) => name.replace(/\(.*/, "").replace(/ (Electric|Power)\b.*/, "").trim();
const FEW = 8; // companies shown before "See all"

function buy({ all }) {
  const s = onSale(), b = state.buy;
  const list = [...(s.discos?.list ?? []).map((d) => ({ id: d.id, name: d.name, short: shortName(d.name) }))];
  if (s.ena) list.splice(FEW - 1, 0, { id: "", name: "ENA meter", short: "ENA meter" });
  const picked = b.disco ?? (s.discos ? "?" : ""); // the customer chooses, because a wrong guess finds the wrong meter
  const shown = all || list.findIndex((d) => d.id === picked) >= FEW ? list : list.slice(0, FEW);
  return `${head("Add your meter", true)}<form data-form="review" novalidate>
    ${s.discos ? `<fieldset><legend>Electricity company</legend><div class="chips three">${shown.map((d) => `<label><input type="radio" name="disco" value="${esc(d.id)}" aria-label="${esc(d.name)}"${d.id === picked ? " checked" : ""}><span>${esc(d.short)}</span></label>`).join("")}${shown.length < list.length ? '<button type="button" data-act="allcompanies">See all</button>' : ""}</div></fieldset>
      <fieldset data-type${picked && picked !== "?" ? "" : " hidden"}><legend>Meter type</legend><div class="chips two">${[["prepaid", "Prepaid", "you get a token"], ["postpaid", "Postpaid", "you pay a bill"]].map(([v, name, what]) => `<label><input type="radio" name="type" value="${v}"${(b.type ?? "prepaid") === v ? " checked" : ""}><span>${name}<small>${what}</small></span></label>`).join("")}</div></fieldset>` : ""}
    ${field("meterNumber", "Meter number", 'class="number" inputmode="numeric" autocomplete="off" maxlength="25" placeholder="4512 8890 231"', groupMeter(b.meterNumber))}
    <div class="found" role="status" hidden></div>
    ${field("label", "Name it (optional)", 'maxlength="30" placeholder="Home, shop, Mum\'s house"', b.label)}
    ${field("email", "Email for the receipt", 'type="email" autocomplete="email" autocapitalize="off"', b.email ?? state.me.email)}
    ${field("phone", "Phone", 'type="tel" autocomplete="tel"', b.phone ?? state.me.phone)}
    ${errorBox}<button class="btn" type="submit">Continue${b.amount ? ` with ₦${withCommas(b.amount)}` : ""}</button><p class="fine mid">You check the name and the price before you pay.</p></form>`;
}
/** What is typed on the page so far, so nothing is lost when it is drawn again. */
function keepPlace(form) {
  const f = Object.fromEntries(new FormData(form).entries());
  Object.assign(state.buy, { disco: f.disco ?? (onSale().discos ? "?" : ""), type: f.type || "prepaid", meterNumber: cleanMeter(f.meterNumber), label: f.label.trim(), email: f.email.trim(), phone: f.phone.trim() });
}
const checkUnits = (b) => api("/api/meters/check", { meterNumber: b.meterNumber, amountNaira: b.amount, ...(b.disco ? { disco: b.disco, type: b.type, ...(inviting() ? { email: b.email, phone: b.phone, ...inviteOf("power") } : {}) } : {}) }, asker());
/** Shows whose meter it is as soon as the number is in. Only a preview: Continue asks again. */
let looking = 0;
function lookUp(form) {
  clearTimeout(looking);
  const box = $(".found", form), b = state.buy;
  box.hidden = true;
  if (b.disco === "?" || !b.amount || !validMeter(b.meterNumber)) return;
  const mine = (looking = setTimeout(async () => {
    const q = await checkUnits(b).catch(() => null); // a problem is explained when they tap Continue
    if (mine !== looking || !q?.holder || !box.isConnected) return;
    box.innerHTML = `<small>This meter belongs to</small><b>${esc(q.holder)}</b><small>Check the name. Units can't be moved to another meter.</small>`;
    box.hidden = false;
  }, 300));
}

/** Asks for the price and shows it. The page gets its own copy of the purchase, so nothing tapped meanwhile can change what is paid for. */
async function showPrice(then) {
  const same = samePage(), b = { ...state.buy }, quote = await checkUnits(b);
  if (!same()) return; // they went elsewhere while we asked
  await then?.(b);
  if (same()) go("review", { quote, buy: b });
}

function review({ quote, buy: b }) {
  const ena = !b.disco, bill = b.type === "postpaid" && b.disco;
  return payPage("pay", toPay(quote), `<dl class="sheet">${row(bill ? "Electricity bill" : "Electricity", money(quote.totalKobo - quote.serviceChargeKobo))}${row("Service charge", money(quote.serviceChargeKobo))}${savingRow(quote)}
    ${quote.unitsKwhMilli ? row("Units you get", `${kwh(quote.unitsKwhMilli / 1000)} kWh`) : ""}</dl>
    <div class="who">${who(quote.supplier, quote.holder || quote.supplier, `${quote.supplier}, ${groupMeter(quote.meterNumber)}`)}</div>
    <dl class="sheet">${row("Receipt to", b.email)}</dl>${b.disco ? askInvite(quote, "power") : ""}
    <p class="fine">Not your name? Go back and check the meter number. ${bill ? "A payment" : "Units"} can't be moved to another meter.</p>`,
  ena ? "" : bill ? "If your bill isn't paid, you get a full refund." : "If no token was sold, you get a full refund.", !ena);
}

function add() {
  return `${head("Add a meter", true)}<form data-form="add" novalidate>
    ${field("number", "Meter number", 'inputmode="numeric" autocomplete="off" maxlength="25" placeholder="4512 8890 231"')}
    ${field("label", "Name it (optional)", 'maxlength="30" placeholder="Home, shop, Mum\'s house"')}
    ${errorBox}<button class="btn" type="submit">Add meter</button><p class="fine">${signedIn() ? "Saved on this phone and in your account." : "Saved on this phone only."}</p></form>`;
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
    <button class="plain" data-act="forget:${esc(number)}">Remove this meter${signedIn() ? "" : " from the phone"}</button>`;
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
  return `${backBar}<section class="status ok"><p class="tag">${icon("ok")}All set</p><h1 class="big">${esc(title)}</h1><p>${esc(text)}</p></section><button class="btn" data-act="home">Done</button>`;
}

/* ---------------------------------------------------------------- Products: shown here, sold on the website */
const product = (id) => state.shop?.products.find((p) => p.id === id);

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
const priceOf = (p) => (p.priceNgn ? money(p.priceNgn * 100) : "Price on request");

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
  const top = `${brand()}<section class="hero"><h1 class="big">Power made where you use it</h1><img src="img/hero.webp" alt="An ENA portable power station between solar panels at sunset"></section>`;
  if (!state.shop) return `${top}${state.shopError ? "" : spin("Loading…")}`;
  const groups = [...new Set(state.shop.products.map((p) => p.category))];
  return `${top}${groups.map((g) => {
    const list = state.shop.products.filter((p) => p.category === g && (sizesOf(p)[0] ?? p) === p); // one card for each family
    return `<h2>${esc(g)}</h2><div class="goods${list.length > 1 ? " two" : ""}">${list.map(card).join("")}</div>`;
  }).join("")}`;
}
/** ENA's own advert on the home page, under what the app sells. */
const advert = () => `<button class="advert" data-act="tab:shop"><img src="img/hero.webp" alt="" loading="lazy"><span><b>Power made where you use it</b><small>ENA batteries, portable power and solar</small></span>${icon("next")}</button>`;

/** Splits the figures out of a description such as "6,000+ cycles, 95% depth of discharge, 5-year warranty". */
function facts(text) {
  const parts = text.split(/\. (?=[A-Z\d])/);
  const at = parts.findIndex((t) => /cycles/.test(t) && /depth of discharge/.test(t) && /year warranty/.test(t));
  const m = at < 0 ? null : /^([\d,]+\+?) cycles, (\d+%) depth of discharge, (\d+)-year warranty$/.exec(parts[at].replace(/\.$/, ""));
  if (!m) return { text, tiles: [] };
  const rest = parts.filter((_, i) => i !== at).join(". ");
  return { text: /\.$/.test(rest) ? rest : `${rest}.`, tiles: [[m[1], "charge cycles"], [m[2], "depth of discharge"], [`${m[3]} years`, "warranty"]] };
}

function productPage({ id }) {
  const p = product(id);
  if (!p) return shop();
  const list = sizesOf(p), about = facts(p.description);
  return `${backBar}
    <img class="photo" src="img/${esc(p.image)}.webp" alt="${esc(p.name)}">
    <div class="name"><h1 class="big">${nameOf(p)}</h1><p class="price">${priceOf(p)}${p.priceNgn ? ` <small>${esc(p.unit)}, VAT included</small>` : ""}</p></div>
    ${list.length ? `<div><p class="ask">Size <small>in kWh</small></p>${sizes(list, p.id)}</div>` : ""}
    ${about.tiles.length ? `<dl class="tiles">${about.tiles.map(([n, t]) => `<div><dd>${esc(n)}</dd><dt>${esc(t)}</dt></div>`).join("")}</dl>` : ""}
    <p>${esc(about.text)}</p>
    <button class="btn" data-act="quote">Ask us about it</button>
    <button class="btn ghost" data-act="open:/shop">See it on enapoint.com</button>
    <p class="fine mid">This app doesn't sell products. We reply by email within one working day.</p>`;
}

/* ---------------------------------------------------------------- Orders */
function orders() {
  return `${head("Orders")}${state.orders.length ? `<div class="list tall">${state.orders.map((o) =>
    `<button class="item" data-act="order:${esc(o.ref)}"><span><b>${esc(o.title)}</b><small>${o.to ? `${esc(o.to)} · ` : ""}${money(o.amount, o.currency)} · ${esc(new Date(o.at).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }))}</small></span><em class="${o.tone}">${esc(o.label)}</em></button>`).join("")}</div>`
    : `<section class="empty"><i class="sign">${icon("orders")}</i><h2>No orders yet</h2><p>Every payment you start in this app is kept here with its order number, even if the connection drops.</p></section>${unitsOn() ? '<button class="btn" data-act="tab:power">Buy electricity or pay a bill</button>' : ""}`}
    ${offerAccount("Find orders from another phone", "Sign in with the email on your receipts")}`;
}

function order({ ref }) {
  const o = state.orders.find((x) => x.ref === ref);
  if (!o) return orders();
  const again = recents([{ ...o, paid: true, elsewhere: false }], onSale()).length > 0;
  const token = o.token ? `<div class="token"><p aria-label="Token">${esc(groupMeter(o.token))}</p><small>${esc(o.text)}</small></div>` : "";
  const share = `<button class="btn ghost" data-act="share:${esc(ref)}">${icon("share")}Share</button>`;
  return `${backBar}<section class="status ${o.tone}"><p class="tag">${icon(o.tone)}${esc(o.token ? "Paid and delivered" : o.label)}</p><h1 class="big">${esc(o.heading)}</h1>${o.token ? "" : `<p>${esc(o.text)}</p>`}${o.poll ? spin("Checking…") : ""}</section>
    ${token ? `${token}<div class="pair"><button class="btn" data-act="copy:${esc(ref)}">${icon("copy")}Copy</button>${share}</div>` : ""}
    ${(o.pins ?? []).map((p, i) => `<div class="token"><p aria-label="PIN">${esc(p.pin)}</p>${p.serial ? `<small>Serial number ${esc(p.serial)}${p.expires ? `. Use before ${esc(p.expires)}` : ""}</small>` : ""}</div><button class="btn" data-act="copy:${esc(ref)}:${i}">Copy the PIN</button>`).join("")}
    ${o.canPay && o.url ? `<button class="btn" data-act="payagain:${esc(ref)}">Open the payment page</button>` : ""}
    <dl class="sheet">${o.units ? row("Units", `${o.units} kWh`) : ""}${row("For", o.title)}${o.plan ? row("Plan", o.plan) : ""}${o.to ? row("Number", o.to) : ""}${o.meter ? row("Meter", groupMeter(o.meter)) : ""}${row(o.paid ? "Paid" : "Amount", money(o.amount, o.currency))}${row("Order number", o.ref)}</dl>
    ${o.dueBack && !o.toWallet && o.signed && signedIn() && state.shop?.wallet ? `<div class="list">${link(`towallet:${esc(ref)}`, "Put it in my wallet instead", "Our team still approves it. No wait for your bank", "wallet")}</div>${errorBox}` : ""}
    ${o.elsewhere ? '<p class="fine">This order came from your account, because it was paid for with your email.</p>' : ""}
    <div class="list">${link(`helpfor:${esc(ref)}`, "Get help with this order", "", "help")}</div>
    ${o.paid && o.tone === "ok" ? offerAccount("Keep this on any phone", "Sign in with an email code. It's optional") : ""}
    ${again && o.paid ? `<button class="btn ghost" data-act="again:${esc(ref)}">Buy again</button>` : ""}
    ${token ? "" : share}`;
}

function setOrder(o, result) {
  const s = orderState(result);
  Object.assign(o, { tone: s.tone, label: s.label, heading: s.title, text: s.text, poll: s.poll, canPay: Boolean(s.canPay), paid: result.status === "paid", returned: ["refund-due", "refunding", "refunded"].includes((result.disco ?? result.bill)?.state) });
  const bought = result.disco ?? result.bill;
  Object.assign(o, { dueBack: bought?.state === "refund-due", toWallet: Boolean(bought?.wallet) });
  if (result.mine) o.signed = true;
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
    if (!was && o.paid) { closePage(); if (o.title === "Wallet top-up") freshBalance(); }
    if (JSON.stringify([o.heading, o.poll]) !== o.shown) { o.shown = JSON.stringify([o.heading, o.poll]); return draw(); }
    if (!o.poll) return;
    await new Promise((r) => setTimeout(r, i < 20 ? 4000 : 10000));
    if (mine !== state.polling) return;
  }
}
function fail404(o) { Object.assign(o, { tone: "bad", label: "Not found", heading: "We couldn't find this order", text: "Email info@enapoint.com with the order number.", poll: false }); draw(); }

/** Keeps an order on the phone and shows it. */
async function openOrder(o, result) {
  const saved = { at: Date.now(), ...o };
  setOrder(saved, result);
  state.orders = [saved, ...state.orders.filter((x) => x.ref !== o.ref)]; // the same tap sent twice is one order
  await saveOrders();
  state.tab = "orders";
  state.stack = [{ name: "orders" }, { name: "order", ref: o.ref }];
  draw(true);
}
/** Keeps the order on the phone before the payment page opens, so it can't be lost. */
async function startOrder(o, url) {
  const safe = payUrl(url);
  if (!safe) throw new ApiError("We couldn't open the payment page. You haven't been charged.", 0);
  await openOrder({ ...o, url: safe }, { status: "pending" });
  await openPage(safe, () => { if (now().ref === o.ref) draw(); });
}

/* ---------------------------------------------------------------- Help */
function help() {
  return `${head("Help")}<div class="list">${link("write:support", "Write to us", "We reply by email within one working day", "help")}
    <a class="item" href="tel:+2348179189600"><i class="sign">${icon("call")}</i><span><b>Call Enapoint</b><small>+234 817 918 9600</small></span>${icon("next")}</a>
    <a class="item" href="mailto:info@enapoint.com"><i class="sign">${icon("mail")}</i><span><b>Email</b><small>info@enapoint.com</small></span>${icon("next")}</a></div>
    ${signedIn() ? `<h2>Your account</h2><div class="list">${link("account", "Your account", state.account.email, "person")}</div>` : offerAccount("Sign in or make an account", "Optional. See your meters and orders on any phone", "<h2>Your account</h2>")}${walletLink() ? `<div class="list">${walletLink()}</div>` : ""}${inviteLink()}
    <h2>Common questions</h2><div class="list">
    <details><summary>I paid and nothing happened</summary><p>Open Orders and tap the payment. If it says Waiting, your payment is safe and you don't need to pay again. Tap Get help and we'll trace it with the order number.</p></details>
    <details><summary>Which meters work here?</summary><p>${unitsOn() ? "ENA prepaid meters that are connected to our network." : "You can save and check ENA prepaid meters that are connected to our network. Electricity isn't on sale in the app right now."}${onSale().discos ? " You can also buy tokens for the electricity companies listed when you buy." : unitsOn() ? " This app can't sell tokens for other companies' meters." : ""}</p></details>
    ${onSale().bills ? "<details><summary>I sent airtime or data to the wrong number</summary><p>Airtime, data and PINs can't be taken back once they are sent, so check the number on the last page before you pay.</p></details>" : ""}
    <details><summary>Do I need an account?</summary><p>No. ${state.shop?.accounts ? "You can buy everything without one. An account only keeps your meters and past orders, so you can see them on another phone." : "Your meters, details and orders are kept on this phone only."}</p></details>
    ${onSale().bills || onSale().discos ? "<details><summary>What if my token or bill never comes?</summary><p>We ask the supplier first. If nothing was sold, our team approves a refund of the full amount to the way you paid. After that it can take up to 10 working days to show in your account.</p></details>" : ""}
    ${state.shop?.wallet ? "<details><summary>Can I get my money out of the wallet?</summary><p>Yes, all of it, at any time. Open Wallet and tap Send it back to me. It goes to the card or bank account you added it from, after our team approves it. ENA takes no fee.</p></details>" : ""}
    <details><summary>Can I get a refund on a product I ordered?</summary><p>No refunds, but faulty, damaged or wrong items are replaced.</p></details></div>
    <h2>Your data</h2><div class="list">${link("open:/privacy", "Privacy policy", "", "lock")}${link("open:/shop/terms", "Delivery and returns", "", "truck")}${link("write:delete", "Ask us to delete my data", "For details we hold about you", "bin")}</div>
    <button class="plain" data-act="wipe">Clear everything saved on this phone</button>`;
}

const LETTERS = {
  support: { title: "Write to us", topic: "support", text: "" },
  sales: { title: "Ask about a product", topic: "sales", text: "" },
  delete: { title: "Delete my data", topic: "support", text: "Please delete the personal data you hold about me. My meter number or order number is: " },
};
function write({ kind, about }) {
  const l = LETTERS[kind];
  return `${head(l.title, true)}<form data-form="write" novalidate>${field("name", "Your name", 'autocomplete="name" maxlength="120"', state.me.name)}
    ${field("email", "Email", 'type="email" autocomplete="email" autocapitalize="off"', state.me.email)}
    <label class="field"><span>Message</span><textarea name="message" rows="6" maxlength="4000">${esc(about ? `I'd like to know more about: ${about}. ` : l.text)}</textarea></label>
    ${errorBox}<button class="btn" type="submit">Send</button></form>`;
}
function helpfor({ ref }) {
  return `${head("Get help", true)}<form data-form="helpfor" novalidate><p>Order ${esc(ref)}. You'll get a case number straight away.</p>
    <label class="field"><span>What went wrong?</span><textarea name="message" rows="5" maxlength="2000"></textarea></label>
    ${errorBox}<button class="btn" type="submit">Send</button></form>`;
}

/* ---------------------------------------------------------------- the account: optional, and never asked for before a payment */
const signedIn = () => Boolean(state.account.key);
const offerAccount = (label, sub, title = "") => (state.shop?.accounts && !signedIn() ? `${title}<div class="list">${link("signin", label, sub, "person")}</div>` : "");

function signin({ leaving, email }) {
  return leaving ? `${head("Delete your account", true)}<form data-form="askcode" novalidate>
    <p>This deletes your account, the meters saved in it${inviting() ? " and your invite discounts" : ""}, and signs out every phone. We keep payment records, because the law asks us to. Orders already on this phone stay on it.</p>
    <p>To make sure it's you, we email a code to <b>${esc(state.account.email)}</b>.</p>
    <input type="hidden" name="email" value="${esc(state.account.email)}">${errorBox}<button class="btn" type="submit">Email me a code</button></form>`
    : `${head("Your email", true)}<form data-form="askcode" novalidate><p>We email you a 6-digit code. There is no password, and you can keep buying without an account.</p>
    ${field("email", "Email", 'type="email" autocomplete="email" autocapitalize="off"', email ?? state.account.email ?? state.me.email)}
    ${errorBox}<button class="btn" type="submit">Email me a code</button><p class="fine">Use the email on your receipts, and the orders you paid for with it will show here.</p></form>`;
}
function code({ email, leaving, note }) {
  return `${head("Enter the code", true)}<form data-form="code" novalidate><p>${note ? `${esc(note)} It went to` : "We sent it to"} <b>${esc(email)}</b>. It works for 10 minutes. If you don't see it, look in your spam folder.</p>
    ${field("code", "6-digit code", 'class="number" inputmode="numeric" autocomplete="one-time-code" maxlength="9"')}
    ${errorBox}<button class="btn" type="submit">${leaving ? "Delete my account" : "Sign in"}</button>
    <button type="button" class="plain" data-act="back">Send another code</button></form>`;
}
function account() {
  if (!signedIn()) return help();
  return `${head("Your account", true)}<dl class="sheet">${row("Email", state.account.email)}</dl>
    <p>Your meters are saved in your account. So is every order you pay for with this email. Sign in on another phone to see them there.</p>${errorBox}
    <button class="btn ghost" data-act="signout">Sign out</button>
    <button class="plain" data-act="others">Sign out my other phones</button>
    <button class="plain" data-act="leave">Delete my account</button>`;
}

/** Sends changed meters to the account a moment later. */
let changes = 0, sending = 0;
function changed() {
  if (!signedIn()) return;
  changes++;
  clearTimeout(sending);
  sending = setTimeout(syncAccount, 1500);
}
const savedHere = () => ({ meters: state.meters.map(({ number, label }) => ({ number, label })), places: state.places.map(({ disco, type, number, label }) => ({ disco: disco || "", type: type || "prepaid", number, label: label || "" })), hidden: state.hidden });
const mergeSaved = (base, here, there) => ({
  meters: merge(base.meters, here.meters, there.meters, (m) => m.number),
  places: merge(base.places, here.places, there.places, placeKey).slice(0, 20),
  hidden: merge(base.hidden, here.hidden, there.hidden).slice(-100),
});
const NOTHING = { meters: [], places: [], hidden: [] };
/** The same meters, in whatever order: each phone keeps its own order. */
const alike = (a, b) => { const flat = (s) => JSON.stringify([s.meters, s.places, s.hidden].map((l) => l.map((x) => JSON.stringify(typeof x === "string" ? x : [x.disco, x.type, x.number, x.label])).sort())); return flat(a) === flat(b); };
/** Puts these meters on the phone. A meter already here keeps its reminder. */
function putSaved({ meters, places, hidden }) {
  pin(); // the home page stays on the meter it shows
  const mine = new Map(state.meters.map((m) => [m.number, m]));
  let id = Math.max(0, ...state.meters.map((m) => m.id));
  const gone = state.meters.filter((m) => m.remind && !meters.some((x) => x.number === m.number));
  state.meters = meters.map((m) => Object.assign(mine.get(m.number) ?? { id: ++id }, m));
  Object.assign(state, { places, hidden });
  return Promise.all([clearReminders(gone.map((m) => m.id)), store.set("meters", state.meters), store.set("places", places), store.set("hidden", hidden)]);
}
async function putOrders(list) {
  for (const r of list) {
    const ref = r.order.reference;
    let o = state.orders.find((x) => x.ref === ref);
    if (!o) state.orders.push(o = { ref, title: r.title, plan: r.plan, to: r.to, meter: r.order.meterNumber, again: r.again, elsewhere: true, at: Date.parse(r.order.createdAt) || Date.now() });
    o.account = true;
    setOrder(o, r);
  }
  state.orders.sort((a, b) => b.at - a.at);
  await saveOrders();
}
/** Takes what is in the account off this phone, and whose phone it was. Anything the account doesn't hold stays. */
async function dropAccount(reached = true) {
  const { email, base } = state.account, held = { ...NOTHING, ...base };
  clearTimeout(sending);
  Object.assign(state, { account: {}, invite: "", me: {}, buy: { amount: state.buy.amount }, bill: {}, orders: state.orders.filter((o) => !o.account && !(reached && email && o.email === email)) }); // also one that isn't paid yet, unless the account couldn't be reached to give it back
  await Promise.all([putSaved(mergeSaved(held, savedHere(), NOTHING)), saveOrders(), store.set("account", {}), store.set("me", {}), store.set("invite", "")]);
  pin("");
}
/** The account was deleted or this phone was signed out. Its email and meters are noted, so signing in as somebody else can take them away. */
async function lapse() {
  state.account = { email: state.account.email, id: state.account.id, base: state.account.base };
  await store.set("account", state.account);
}

/** Brings the phone and the account together, one run at a time. */
let syncing = null;
function syncAccount() {
  if (!signedIn() || !state.shop?.accounts) return;
  return (syncing ??= (async () => {
    const { key } = state.account;
    try { await sync(key); } catch (e) {
      if (e.status === 401 && state.account.key === key) { await lapse(); redrawIfFree(); }
      else if (!(e instanceof ApiError)) console.error(e);
    }
  })().finally(() => { syncing = null; }));
}
async function sync(key) {
  const still = () => state.account.key === key;
  clearTimeout(sending);
  for (let i = 0; i < 4 && still(); i++) {
    const { id, version, saved, orders, wallet: money } = await api("/api/account", null, key);
    if (!still()) return;
    const at = changes, here = savedHere();
    const base = state.account.id === id && state.account.base; // an account deleted and made again starts from nothing
    const both = mergeSaved(base || NOTHING, here, saved);
    let held = saved;
    if (!alike(both, saved)) {
      try { held = (await api("/api/account/saved", { version, ...both }, key)).saved; }
      catch (e) { if (e.status === 409) continue; throw e; } // another phone saved in between: read again
      if (!still()) return;
    }
    Object.assign(state.account, { id, base: held, wallet: money });
    await Promise.all([putSaved(mergeSaved(here, savedHere(), both)), store.set("account", state.account), putOrders(orders)]); // with what changed while we asked
    if (!still()) return;
    redrawIfFree();
    if (at !== changes) sending = setTimeout(syncAccount, 1500);
    return;
  }
}

const PAGES = { wallet: walletPage, addmoney, takeout, takecode, invited, invites, signin, code, account, power, places: placesPage, buy, review, bill, plans, billreview, add, meter, register, done, shop, product: productPage, orders, order, help, write, helpfor };
const AFTER = {
  wallet: loadWallet,
  invites: loadInvites,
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
  if (now() !== page) return;
  if (!$("form", view)) return draw();
  // Only the cards change: the amount being typed, or a price being checked, must not be lost.
  for (const m of state.meters) { const card = $(`[data-act="meter:${m.number}"]`); if (card) card.outerHTML = meterCard(m); }
}

/* ---------------------------------------------------------------- taps */
const ACTIONS = {
  back, home: () => tab(state.tab), tab, add: () => go("add"),
  amount: (n) => setAmount(Number(n)),
  places: () => go("places"),
  place: (key) => { choosePlace(key); tab("power"); },
  dropplace: async (key, button) => {
    if (!button.dataset.sure) { button.dataset.sure = "1"; button.setAttribute("aria-label", button.getAttribute("aria-label").replace("Remove", "Tap again to remove")); button.textContent = "Remove?"; return; } // a double tap must not take the next one too
    state.places = state.places.filter((p) => placeKey(p) !== key);
    await Promise.all([savePlaces(), hidePlace(key)]); // hidden, or a paid order would bring it back
    if (places().length) draw(); else tab("power");
  },
  newplace: () => { const { amount, ...b } = state.buy; state.buy = currentPlace() ? { amount } : { amount, ...b }; go("buy"); },
  allcompanies: () => { keepPlace($("form", view)); now().all = true; const y = scrollY; draw(); scrollTo(0, y); },
  bill: (kind) => {
    const k = billKind(kind), phone = k.services[0].account === "phone" ? state.me.phone ?? "" : "";
    const name = networkOf(phone);
    state.bill = { kind, account: phone, service: name && k.services.find((x) => x.name.startsWith(name))?.id, amount: null };
    go("bill", { kind });
  },
  again: (ref) => {
    const a = state.orders.find((o) => o.ref === ref).again;
    if (a.kind === "power") { state.buy = { amount: a.amount }; const key = placeKey({ ...a, number: a.meterNumber });
      if (places().some((p) => p.key === key) || !state.orders.find((o) => o.ref === ref).elsewhere) { choosePlace(key); tab("power"); }
      else { Object.assign(state.buy, { disco: a.disco ?? "", type: a.type, meterNumber: a.meterNumber }); go("buy"); } // not a meter of this phone: they check it first
    }
    else { state.bill = { kind: a.kind, service: a.service, account: a.account, amount: a.amount, last: a.plan }; go("bill", { kind: a.kind }); }
  },
  only: (g) => { if (state.asking) return; now().only = g; const y = scrollY; draw(); scrollTo(0, y); },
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
  buyfor: (n) => { choosePlace(placeKey({ number: n })); tab("power"); },
  meter: (n) => { if (now().name !== "meter") go("meter", { number: n }); },
  refresh: async (n) => { delete state.live[n]; draw(); },
  register: () => go("register", { number: now().number }),
  retry: async () => { await loadShop(); if (state.shopError) redrawIfFree(); else shopArrived(); },
  product: (id) => go("product", { id }),
  size: (id) => { state.pick = id; if (now().name === "product") now().id = id; draw(); },
  quote: () => go("write", { kind: "sales", about: product(now().id).name }),
  order: (ref) => { const o = state.orders.find((x) => x.ref === ref); if (o && o.tone !== "ok") o.poll = true; go("order", { ref }); },
  payagain: (ref) => openPage(state.orders.find((x) => x.ref === ref).url, () => draw()),
  share: (ref) => {
    const o = state.orders.find((x) => x.ref === ref);
    shareText([`Enapoint order ${o.ref}`, o.title, o.meter && `Meter ${groupMeter(o.meter)}`, o.token && `Token ${groupMeter(o.token)}`, o.units && `${o.units} kWh`, `${money(o.amount, o.currency)}: ${o.label}`].filter(Boolean).join("\n"));
  },
  helpfor: (ref) => go("helpfor", { ref }),
  write: (kind) => go("write", { kind }),
  signin: () => go("signin"),
  joinin: () => go("signin", { next: "invites" }),
  wallet: () => go("wallet"),
  walletin: () => go("signin", { next: "wallet" }),
  walletagain: () => { now().error = ""; draw(); },
  addmoney: () => go("addmoney"),
  takeout: () => go("takeout", { kobo: now().held.balanceKobo }),
  towallet: async (ref, button) => {
    button.disabled = true;
    const o = state.orders.find((x) => x.ref === ref), page = now();
    try { await api("/api/wallet/refund", { reference: ref }, state.account.key); await refreshOrder(o); if (now() === page) draw(); }
    catch (e) { button.disabled = false; if (now() === page) fail(view, e.message); }
  },
  invited: () => go("invited"),
  invites: () => go("invites"),
  invitesagain: () => { now().error = ""; draw(); },
  sendcode: () => shareText(`I buy electricity and pay bills in the ENA Point app. Use my code ${now().mine.code} and get ${off()} off your first purchase of electricity or TV, from ₦${withCommas(inviting().minNaira)}: https://www.enapoint.com/app`),
  leave: () => go("signin", { leaving: true }),
  account: () => go("account"),
  signout: async (_, button) => {
    if (!button.dataset.sure) { button.dataset.sure = "1"; button.textContent = "Tap again. Your meters and orders leave this phone and stay in your account"; return; }
    button.disabled = true;
    const { key } = state.account;
    let reached = true;
    try {
      await syncing;
      // Nothing may be lost. If the account can't be reached for another reason than the internet, what it doesn't hold stays on the phone.
      if (signedIn()) await sync(key).catch((e) => { if (!e.status || e.status === 401) throw e; reached = false; });
      await api("/api/account/signout", {}, key);
    } catch (e) {
      if (e.status !== 401) { button.disabled = false; return fail(view, e.message); }
      await lapse();
    }
    if (!signedIn()) return go("done", { title: "You're signed out", text: "This phone was already signed out of your account, so its meters and orders are still here. To remove them, open Help and tap Clear everything saved on this phone." });
    await dropAccount(reached);
    tab("help");
  },
  others: async (_, button) => {
    button.disabled = true;
    try { await api("/api/account/others", {}, state.account.key); button.textContent = "Your other phones are signed out"; }
    catch (e) { button.disabled = false; fail(view, e.message); }
  },
  open: (path) => openPage(SITE + path),
  forget: async (n, button) => {
    if (signedIn() && !button.dataset.sure) { button.dataset.sure = "1"; button.textContent = "Tap again to remove it from your account and other phones"; return; }
    const m = state.meters.find((x) => x.number === n);
    if (m?.remind) await clearReminders([m.id]);
    state.meters = state.meters.filter((x) => x.number !== n);
    state.places = state.places.filter((x) => x.disco || x.number !== n);
    await Promise.all([saveMeters(), savePlaces(), hidePlace(placeKey({ number: n }))]); tab("power");
  },
  wipe: (_, button) => {
    if (!button.dataset.sure) { button.dataset.sure = "1"; button.textContent = "Tap again to clear meters, orders and details"; return; }
    clearReminders(state.meters.filter((m) => m.remind).map((m) => m.id));
    if (signedIn()) api("/api/account/signout", {}, state.account.key).catch(() => {});
    clearTimeout(sending);
    store.clear();
    Object.assign(state, { account: {}, invite: "", meters: [], places: [], hidden: [], place: "", orders: [], me: {}, live: {}, buy: { amount: 5000 }, bill: {} });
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
  if (now().name === "power" && el.name === "amount") setAmount(amountOf(el.value));
  if (el.name === "disco") $("[data-type]").hidden = !el.value;
  if (now().name === "buy" && ["disco", "type", "meterNumber"].includes(el.name)) {
    keepPlace(el.form);
    if (el.name === "meterNumber") el.value = groupMeter(el.value);
    lookUp(el.form);
  }
  if (el.name === "service" && ["internet", "exam"].includes(now().kind)) { keepBill(el.form); draw(); } // each asks for a different number
  if (el.name === "amount" && el.type === "radio") { const o = $("[name=other]"); if (o) o.value = ""; }
  if (el.dataset.remind) {
    const m = state.meters.find((x) => x.number === el.dataset.remind);
    const ok = await setReminder(m.id, m.label || "your meter", el.checked);
    if (!ok) { el.checked = false; fail(view, `Notifications are off for ENA Point. Turn them on in the ${PHONE === "Android" ? "phone" : "iPhone"}'s Settings.`); }
    if (ok && el.checked && !state.meters.includes(m)) return clearReminders([m.id]); // removed while the phone was asking
    m.remind = el.checked;
    await store.set("meters", state.meters);
  }
});
document.addEventListener("input", (e) => {
  if (now().name === "power" && e.target.name === "amount") {
    const box = e.target, kept = (t) => t.replace(/[^\d.]/g, "").length;
    const before = kept(box.value.slice(0, box.selectionStart ?? box.value.length));
    setAmount(amountOf(box.value), /\.\d{0,2}/.exec(box.value)?.[0]);
    let at = 0; while (at < box.value.length && kept(box.value.slice(0, at)) < before) at++;
    box.setSelectionRange(at, at); // the commas move, the cursor stays by its digit
    return;
  }
  if (e.target.name === "account" && ["airtime", "data"].includes(now().kind)) {
    const name = networkOf(e.target.value);
    const k = name && billKind(now().kind).services.find((x) => x.name.startsWith(name));
    if (k) e.target.form.querySelector(`[value="${k.id}"]`).checked = true;
  }
  if (e.target.name === "other" && e.target.value) document.querySelectorAll("[name=amount]").forEach((r) => { r.checked = false; });
});

/* ---------------------------------------------------------------- forms */
const FORMS = {
  async askcode(f) {
    const { leaving, next } = now(), email = f.email.trim().toLowerCase();
    if (!validEmail(email)) throw new ApiError("Please enter a valid email address.");
    const same = samePage();
    let note = "";
    try { await api("/api/account/code", { email, purpose: leaving ? "delete" : "signin" }); }
    catch (e) { if (e.status !== 409) throw e; note = e.message; } // one is already on its way: let them type it
    if (!same()) return;
    now().email = email; // still there after "Send another code"
    go("code", { email, leaving, note, next });
  },
  async code(f) {
    const { email, leaving, next } = now(), code = f.code.replace(/\D/g, "");
    if (code.length !== 6) throw new ApiError("The code has 6 digits.");
    if (leaving) {
      await api("/api/account/delete", { email, code });
      clearTimeout(sending);
      await lapse(); // somebody else signing in on this phone later must not get these meters
      state.stack = [{ name: "help" }];
      return go("done", { title: "Your account is deleted", text: "Every phone is signed out. Your meters and orders stay on this phone until you clear them, or someone else signs in." });
    }
    const { key } = await api("/api/account/signin", { email, code });
    if (state.account.email && state.account.email !== email) await dropAccount(); // never mix two people's meters
    const used = [...state.places, ...state.meters].map(placeKey);
    state.account = { email, key, id: state.account.id, base: state.account.base };
    state.me.email = email; // so the next order lands in this account
    state.buy = { amount: state.buy.amount };
    await Promise.all([store.set("account", state.account), store.set("me", state.me)]);
    const same = samePage();
    await syncAccount(); // without internet they are still signed in, and this happens later
    for (const k of used) if (state.hidden.includes(k)) await hidePlace(k, false); // in use on this phone, whatever another one hid
    if (!same()) return void setTimeout(redrawIfFree); // they are already doing something else
    if (next) { state.tab = "help"; state.stack = [{ name: "help" }, { name: next }]; return draw(true); }
    state.tab = state.orders.length ? "orders" : "help";
    state.stack = [{ name: state.tab }, ...(state.orders.length ? [] : [{ name: "account" }])];
    draw(true);
  },
  async add(f) {
    const number = cleanMeter(f.number);
    if (!validMeter(number)) throw new ApiError("The meter number should be 6 to 20 digits.");
    await hidePlace(placeKey({ number }), false);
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
    await hidePlace(placeKey({ number }), false);
    if (!state.meters.some((m) => m.number === number)) {
      state.meters.push({ number, label: "", id: Math.max(0, ...state.meters.map((m) => m.id)) + 1 });
      await saveMeters();
    }
    go("done", { title: "Meter registered", text: r.reply });
  },
  async amount(f) {
    const amount = amountOf(f.amount), p = currentPlace();
    if (!amount) throw new ApiError("Choose an amount, or type one in whole naira.");
    if (f.place !== (p?.key ?? "")) { draw(); return fail($("form", view), "Your saved meters changed on another phone. Check the meter, then continue."); }
    if (!p) return go("buy");
    const { email = "", phone = "" } = state.me;
    state.buy = { amount, disco: p.disco, type: p.type, meterNumber: p.number, label: p.label, email, phone };
    if (!validEmail(email) || (p.disco && phone.replace(/\D/g, "").length < 10)) return go("buy"); // still needed once
    await showPrice();
  },
  async review() {
    const form = $("form", view), b = state.buy;
    clearTimeout(looking); looking = 0;
    $(".found", form).hidden = true;
    keepPlace(form);
    if (b.disco === "?") throw new ApiError("Choose who supplies this meter. The company's name is on your meter card or last receipt.");
    if (!validMeter(b.meterNumber)) throw new ApiError("The meter number should be 6 to 20 digits.");
    if (!validEmail(b.email)) throw new ApiError("Please enter a valid email address for your receipt.");
    if (b.disco && b.phone.replace(/\D/g, "").length < 10) throw new ApiError("Please enter your phone number. The electricity company asks for it.");
    await showPrice(async (checked) => { await rememberMe({ email: checked.email, phone: checked.phone }); await usedPlace(checked); });
  },
  async addmoney(f) {
    const amount = amountOf(f.other) || Number(f.amount), { minNaira: min, maxNaira: max } = state.shop.wallet;
    if (!(amount >= min && amount <= max)) throw new ApiError(`Choose from ₦${withCommas(min)} to ₦${withCommas(max)}.`);
    const r = await api("/api/wallet/topup", { amountNaira: amount }, state.account.key);
    await startOrder({ ref: r.reference, signed: true, email: state.account.email, title: "Wallet top-up", amount: amount * 100, currency: "NGN" }, r.authorizationUrl);
  },
  async takeout() {
    const { kobo } = now(), same = samePage();
    let note = "";
    try { await api("/api/wallet/code", {}, state.account.key); }
    catch (e) { if (e.status !== 409) throw e; note = e.message; }
    if (same()) go("takecode", { kobo, note });
  },
  async takecode(f) {
    const code = f.code.replace(/\D/g, ""), { kobo } = now();
    if (code.length !== 6) throw new ApiError("The code has 6 digits.");
    await api("/api/wallet/withdraw", { code, balanceKobo: kobo }, state.account.key);
    await freshBalance();
    state.stack = [{ name: state.tab }];
    go("done", { title: "We have your request", text: `${money(kobo)} has left your wallet. Our team approves it, then it goes back to the way you paid. It can take up to 10 working days to show in your account.` });
  },
  async invited(f) {
    const before = state.invite, last = state.stack.at(-2), same = samePage();
    state.invite = f.invite.toUpperCase().replace(/[^A-Z0-9]/g, "");
    try {
      if (!state.invite) throw new ApiError("Type the code your friend sent you.");
      const b = last.buy ?? last.bill;
      const quote = await (last.buy ? checkUnits(b) : askBill(b));
      if (!quote.savingKobo) throw new ApiError(quote.inviteProblem || "This code can't be used here.");
      await store.set("invite", state.invite);
      if (!same()) return;
      state.stack.splice(-2, 2, { ...last, quote });
      draw(true);
    } catch (e) { state.invite = before; throw e; }
  },
  async pay() {
    const { quote, buy: b } = now();
    const body = { meterNumber: b.meterNumber, amountNaira: b.amount, email: b.email, phone: b.phone };
    await usedPlace(b);
    const again = { kind: "power", disco: b.disco, type: b.type, meterNumber: b.meterNumber, amount: b.amount };
    const order = { again, email: b.email.toLowerCase(), title: b.type === "postpaid" && b.disco ? `${quote.supplier} bill` : `${quote.supplier} units`, meter: b.meterNumber, amount: toPay(quote), currency: "NGN" };
    if (b.disco) return buyNow("/api/disco/initialize", { ...body, disco: b.disco, type: b.type, ...shown(quote, "power") }, order, toPay(quote));
    const r = await api("/api/payments/initialize", body);
    await startOrder({ ...order, ref: r.reference }, r.authorizationUrl);
  },
  async bill(f) {
    const same = samePage(), { kind } = now(), b = state.bill;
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
    if (same()) go("plans", { kind, plans: list.plans, found });
  },
  async paybill() {
    const { quote, bill: b } = now();
    const again = { kind: b.kind, service: b.service, account: b.account, plan: b.choice.plan, amount: b.choice.amountNaira };
    await buyNow("/api/bills/initialize", { service: b.service, account: b.account, email: b.email, phone: b.phone, ...shown(quote, b.kind), ...b.choice },
      { again, email: b.email.toLowerCase(), title: quote.title, plan: quote.plan, to: quote.account, amount: toPay(quote), currency: "NGN" }, toPay(quote));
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
  state.fromWallet = e.submitter?.value === "wallet";
  busy(form, "One moment…", () => FORMS[form.dataset.form](values));
});

/* ---------------------------------------------------------------- start */
[state.meters, state.orders, state.me, state.places, state.hidden, state.account, state.place, state.invite, state.tap] = await Promise.all([
  store.get("meters", []), store.get("orders", []), store.get("me", {}), store.get("places", []), store.get("hidden", []), store.get("account", {}), store.get("place", ""), store.get("invite", ""), store.get("tap", {}),
]);
onBack(() => {
  if (state.stack.length > 1) back();
  else if (state.tab !== homeTab()) tab(homeTab());
  else return false;
  return true;
});
onKeyboard((open) => document.documentElement.classList.toggle("typing", open));
tab(opened = homeTab());
await loadShop();
if (state.stack.length === 1) { if (state.tab === opened) tab(homeTab()); else draw(); }
syncAccount();
onResume(async () => {
  await loadShop();
  redrawIfFree();
  syncAccount();
});
if (isNative) document.documentElement.classList.add("native");
