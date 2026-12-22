// Everything that touches the phone or the network. In a normal browser (npm run preview)
// each call falls back to the web equivalent, so the screens can be tested without a Mac.
export const SITE = "https://www.enapoint.com";

const cap = globalThis.Capacitor;
export const isNative = Boolean(cap?.isNativePlatform?.());
const plugin = (name) => (isNative ? cap.Plugins?.[name] : null);

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

/** Calls the Enapoint website's API. Throws ApiError with a message that can be shown as it is. */
export async function api(path, body) {
  const method = body ? "POST" : "GET";
  const headers = { accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) };
  let status, data;
  try {
    const http = plugin("CapacitorHttp");
    if (http) {
      const r = await http.request({ url: SITE + path, method, headers, data: body, connectTimeout: 15000, readTimeout: 30000 });
      status = r.status;
      data = r.data;
      if (typeof data === "string") { try { data = JSON.parse(data); } catch { data = null; } }
    } else {
      const r = await fetch(path, { method, headers, body: body && JSON.stringify(body) });
      status = r.status;
      data = await r.json().catch(() => null);
    }
  } catch {
    throw new ApiError("We can't reach Enapoint. Check your internet connection and try again.", 0);
  }
  if (status >= 200 && status < 300 && data && typeof data === "object") return data;
  if (status === 429) throw new ApiError("Too many tries. Please wait a minute, then try again.", status);
  throw new ApiError(data?.error || "Something went wrong on our side. Please try again in a few minutes.", status);
}

// Payment pages may only be the ones our own server opens.
const PAY_HOSTS = new Set(["checkout.paystack.com", "checkout.stripe.com", "www.enapoint.com", "enapoint.com"]);
export function payUrl(url) {
  try {
    const u = new URL(url, SITE);
    return u.protocol === "https:" && PAY_HOSTS.has(u.hostname) ? u.href : null;
  } catch { return null; }
}

/** Opens a page in the in-app Safari sheet, where the address and the padlock are visible. */
export async function openPage(url, onClose) {
  const browser = plugin("Browser");
  if (!browser) { window.open(url, "_blank", "noopener"); onClose?.(); return; }
  if (onClose) {
    await browser.removeAllListeners();
    browser.addListener("browserFinished", () => { browser.removeAllListeners(); onClose(); });
  }
  await browser.open({ url, presentationStyle: "fullscreen", toolbarColor: "#ffffff" });
}
export async function closePage() {
  try { await plugin("Browser")?.close(); } catch { /* already closed */ }
}

// Saved on this phone only.
export const store = {
  async get(key, fallback) {
    try {
      const p = plugin("Preferences");
      const raw = p ? (await p.get({ key })).value : localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch { return fallback; }
  },
  async set(key, value) {
    const p = plugin("Preferences");
    if (p) await p.set({ key, value: JSON.stringify(value) });
    else localStorage.setItem(key, JSON.stringify(value));
  },
  async clear() {
    const p = plugin("Preferences");
    if (p) await p.clear(); else localStorage.clear();
  },
};

export async function shareText(text) {
  try {
    const p = plugin("Share");
    if (p) await p.share({ text });
    else if (navigator.share) await navigator.share({ text });
    else await navigator.clipboard.writeText(text);
  } catch { /* the customer closed the share sheet */ }
}

/** Weekly reminder to look at a meter. Returns false when notifications are not allowed. */
export async function setReminder(id, meterLabel, on) {
  const p = plugin("LocalNotifications");
  if (!p) return !isNative;
  if (!on) { await p.cancel({ notifications: [{ id }] }); return true; }
  if ((await p.requestPermissions()).display !== "granted") return false;
  await p.schedule({ notifications: [{
    id, title: "Check your meter", body: `See how many units are left on ${meterLabel}.`,
    schedule: { on: { weekday: new Date().getDay() + 1, hour: 18, minute: 0 } },
  }] });
  return true;
}
export async function clearReminders(ids) {
  if (ids.length) await plugin("LocalNotifications")?.cancel({ notifications: ids.map((id) => ({ id })) });
}

export function onResume(fn) {
  const p = plugin("App");
  if (p) p.addListener("appStateChange", (s) => { if (s.isActive) fn(); });
  else document.addEventListener("visibilitychange", () => { if (!document.hidden) fn(); });
}
