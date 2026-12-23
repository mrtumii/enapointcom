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
  return { ena, discos, any: ena || Boolean(discos), anyAmount: shop?.topups?.provider !== "stripe" };
}

/**
 * Turns the server's answer about an order into what the customer sees.
 * tone: ok = finished, wait = still moving, bad = needs attention. poll = ask again soon.
 */
export function orderState(result) {
  const { status, disco, token } = result;
  if (status === "expired") return { tone: "bad", label: "Not paid", title: "This payment page closed before it was paid", text: "No money was taken. You can start again.", poll: false };
  if (status === "failed") return { tone: "bad", label: "Not completed", title: "The payment didn't go through", text: "If money left your account, don't pay again. Tap Get help and we'll trace it.", poll: false, canPay: true };
  if (status !== "paid") return { tone: "wait", label: "Not confirmed", title: "Waiting for your payment", text: "Bank transfers can take a few minutes. If you've paid, don't pay again: this page updates by itself.", poll: true, canPay: status === "pending" };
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
