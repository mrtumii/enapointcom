// Rules with no screen or network in them, so they can be tested on their own.
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const cleanMeter = (v) => String(v ?? "").replace(/[\s-]/g, "");
export const groupMeter = (v) => cleanMeter(v).replace(/(\d{4})(?=\d)/g, "$1 ");
export const validMeter = (v) => /^\d{6,20}$/.test(cleanMeter(v));
export const validEmail = (v) => /^[^@\s]+@[^@\s.]+\.[^@\s]+$/.test(String(v ?? "").trim());

export const money = (minor, currency = "NGN") => {
  const value = minor / 100;
  return (currency === "USD" ? "$" : "₦") + value.toLocaleString("en-NG", { minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2 });
};
export const kwh = (n, digits = 1) => (typeof n === "number" ? n.toLocaleString("en-NG", { maximumFractionDigits: digits }) : "—");

export function ago(iso, now = Date.now()) {
  const at = new Date(iso).getTime();
  if (!Number.isFinite(at)) return "unknown";
  const m = Math.round((now - at) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

export const LOW_KWH = 10;

/** What is for sale right now. The website's server decides; the app never assumes. */
export function sales(shop) {
  const ena = Boolean(shop) && (shop.topups?.provider ?? "none") !== "none";
  const discos = shop?.discos?.list?.length ? shop.discos : null;
  const bills = shop?.bills?.kinds?.length ? shop.bills : null;
  const units = ena || Boolean(discos);
  return { ena, discos, bills, units, any: units || Boolean(bills), anyAmount: shop?.topups?.provider !== "stripe" };
}

const BILL_DONE = { airtime: "Airtime sent", data: "Data sent", tv: "Your TV is paid", internet: "Your internet is paid" };

/**
 * Turns the server's answer about an order into what the customer sees.
 * tone: ok = finished, wait = still moving, bad = needs attention. poll = ask again soon.
 */
export function orderState(result) {
  const { status, disco, bill, token, wallet } = result;
  if (status === "expired") return { tone: "bad", label: "Not paid", title: "This payment page closed before it was paid", text: "No money was taken. You can start again.", poll: false };
  if (status === "failed") return { tone: "bad", label: "Not completed", title: "The payment didn't go through", text: "If money left your account, don't pay again. Tap Get help and we'll trace it.", poll: false, canPay: true };
  if (status !== "paid") return { tone: "wait", label: "Not confirmed", title: "Waiting for your payment", text: "Bank transfers can take a few minutes. If you've paid, don't pay again: this page updates by itself.", poll: true, canPay: status === "pending" };
  if (wallet) return { tone: "ok", label: "Added", title: "The money is in your wallet", text: "You can spend it here, or send it back to yourself at any time.", poll: false };
  const bought = bill ?? disco;
  if (bought?.wallet && bought.state === "refund-due") return { tone: "wait", label: "Refund waiting", title: "Your refund is waiting for approval", text: "We couldn't deliver this, so the full amount goes back to your wallet. Our team has to approve it first. Please don't pay again for this order.", poll: true };
  if (bought?.wallet && bought.state === "refunded") return { tone: "ok", label: "Back in your wallet", title: "Your money is back in your wallet", text: "We couldn't deliver this, so the full amount is in your wallet again.", poll: false };
  if (bought?.state === "refund-due") return { tone: "wait", label: "Refund waiting", title: "Your refund is waiting for approval", text: "We couldn't deliver this, so the full amount is owed back to you. Our team has to approve it first, and we email you when they have. Please don't pay again for this order.", poll: true };
  if (bought?.state === "refunding") return { tone: "wait", label: "Money coming back", title: "We're sending your money back", text: "We couldn't deliver this, so the full amount is going back to the way you paid. It can take up to 10 working days to show in your account.", poll: true };
  if (bought?.state === "refunded") return { tone: "ok", label: "Money sent back", title: "Your money was sent back", text: "We couldn't deliver this. The full amount went back to the way you paid, and can take up to 10 working days to show in your account.", poll: false };
  if (bill) {
    if (bill.state === "delivered") {
      return bill.pins?.length ? { tone: "ok", label: "PIN ready", title: "Your PIN is ready", text: "Keep it private. Anyone who has it can use it.", poll: false }
        : { tone: "ok", label: "Delivered", title: BILL_DONE[bill.kind] ?? "Done", text: "Confirmed. We also sent the receipt to your email.", poll: false };
    }
    if (bill.state === "stuck") return { tone: "wait", label: "Being checked", title: "Our team is checking this order", text: "Your payment is safe with this order number. You don't need to pay again.", poll: false };
    return { tone: "wait", label: "Waiting", title: `Paid. Waiting for ${bill.name}`, text: "You can close the app; your order stays here. You don't need to pay again.", poll: true };
  }
  if (disco) {
    if (disco.state === "delivered") {
      return disco.token
        ? { tone: "ok", label: "Token ready", title: "Your token is ready", text: "Type the 20 digits into your meter, then press Enter.", poll: false }
        : { tone: "ok", label: "Bill paid", title: "Your bill is paid", text: "Your electricity company has recorded the payment.", poll: false };
    }
    if (disco.state === "stuck") return { tone: "wait", label: "Being checked", title: "Our team is checking this order", text: "Your payment is safe with this order number. You don't need to pay again.", poll: false };
    return { tone: "wait", label: "Waiting", title: "Paid. Getting your token", text: "We're waiting for your electricity company. You can close the app; your order stays here.", poll: true };
  }
  if (token) {
    return token.status === "delivered"
      ? { tone: "ok", label: "Sent to your meter", title: "Your units were sent to your meter", text: "The meter adds them to its balance.", poll: false }
      : { tone: "wait", label: "Waiting", title: "Paid. Waiting for your meter", text: "We'll send the units as soon as your meter can be reached. You don't need to pay again.", poll: true };
  }
  return { tone: "ok", label: "Paid", title: "Thank you for your order", text: "Our team will contact you with the delivery price and date.", poll: false };
}

/* ---------------------------------------------------------------- airtime, data, TV, internet and exam PINs */
const PREFIXES = {
  MTN: ["0703", "0704", "0706", "0707", "0803", "0806", "0810", "0813", "0814", "0816", "0903", "0906", "0913", "0916"],
  Airtel: ["0701", "0708", "0802", "0808", "0812", "0901", "0902", "0904", "0907", "0911", "0912"],
  Glo: ["0705", "0805", "0807", "0811", "0815", "0905", "0915"],
  T2: ["0809", "0817", "0818", "0908", "0909"],
};
/** 0803 000 0000 however it was typed, or "" when it isn't a Nigerian phone number. */
export function phoneNumber(v) {
  const m = /^(?:\+?234|0)?([789]\d{9})$/.exec(String(v ?? "").replace(/[\s()-]/g, ""));
  return m ? `0${m[1]}` : "";
}
/** The network a number started on. Only a first guess: people keep their number when they change network. */
export function networkOf(v) {
  const digits = String(v ?? "").replace(/[\s()-]/g, "").replace(/^\+?234/, "0");
  return Object.keys(PREFIXES).find((n) => PREFIXES[n].includes(digits.slice(0, 4))) ?? null;
}

/** How long a plan lasts, read from its name: "Daily", "Weekly", "Monthly", "Longer", or "Other" when it doesn't say. */
export function planLength(name) {
  const m = /(\d+)\s*-?\s*(h(?:ou)?rs?|days?|weeks?|months?|years?)\b/i.exec(name);
  const each = { h: 1 / 24, d: 1, w: 7, m: 30, y: 365 };
  const word = /\b(daily|weekly|monthly|yearly)\b/i.exec(name);
  const days = m ? m[1] * each[m[2][0].toLowerCase()] : word ? each[word[1][0].toLowerCase()] : null;
  return days === null ? "Other" : days <= 3 ? "Daily" : days <= 14 ? "Weekly" : days <= 31 ? "Monthly" : "Longer";
}

/** The last different things paid for in this app that can still be bought, newest first. */
export function recents(orders, on, max = 4) {
  const seen = new Set();
  return orders.filter((o) => {
    const a = o.again;
    if (!a || !o.paid || o.elsewhere || !(a.kind === "power" ? (a.disco ? on.discos?.list.some((d) => d.id === a.disco) : on.ena) : on.bills?.kinds.some((k) => k.kind === a.kind && k.services.some((s) => s.id === a.service)))) return false;
    const key = [a.kind, a.disco ?? a.service, a.meterNumber ?? a.account].join();
    return !seen.has(key) && seen.add(key);
  }).slice(0, max);
}

/* ---------------------------------------------------------------- the amount and the meters on the home page */
/** "7,500" or "₦7500" as 7500. Anything after a dot is dropped. */
export const amountOf = (v) => Number(String(v ?? "").replace(/\..*$/, "").replace(/\D/g, ""));
export const withCommas = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ",");
export const placeKey = (p) => [p.disco || "ena", p.disco ? p.type || "prepaid" : "prepaid", p.number].join("|");

/**
 * One list from a phone's and the account's, given `base`: the account's list when they last agreed.
 * What was added, renamed or removed here since then is done to the account's list as well, so two phones never undo each other.
 */
export function merge(base = [], here = [], there = [], keyOf = (x) => x) {
  const map = (list) => new Map(list.map((x) => [keyOf(x), x]));
  const [b, h, t] = [map(base), map(here), map(there)], same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  return [
    ...here.flatMap((x) => {
      const k = keyOf(x), theirs = t.get(k);
      if (b.has(k) && same(b.get(k), x)) return theirs ? [theirs] : []; // untouched here: the account decides
      return [!b.has(k) && theirs && x.label === "" ? theirs : x]; // a name given on another phone is kept
    }),
    ...there.filter((x) => !h.has(keyOf(x)) && !b.has(keyOf(x))),
  ];
}

/** Orders from another phone don't count: anyone can type somebody's email when they pay, and their meter must not turn up here. */
/** Every meter this phone knows that can be paid for now, once each: the last used first, then paid orders, then saved ENA meters. Not the ones they removed. */
export function places({ places: used = [], orders = [], meters = [], hidden = [] }, on) {
  const seen = new Set(hidden);
  const paid = orders.filter((o) => o.paid && !o.elsewhere && o.again?.kind === "power").map(({ again: a }) => ({ disco: a.disco, type: a.type, number: a.meterNumber }));
  return [...used, ...paid, ...meters].flatMap((p) => {
    const disco = p.disco || "", company = disco ? on.discos?.list.find((d) => d.id === disco) : on.ena && { name: "ENA" };
    const key = placeKey(p);
    if (!company || seen.has(key)) return [];
    seen.add(key);
    return [{ key, disco, type: (disco && p.type) || "prepaid", number: p.number, supplier: company.name, label: p.label || (disco ? "" : meters.find((m) => m.number === p.number)?.label) || "" }];
  });
}
