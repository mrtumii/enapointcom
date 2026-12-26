import { onLiveSite } from "./shop.mts";

/*
 * VTpass, the supplier of Disco tokens, airtime, data, TV, internet and exam PINs. https://vtpass.com/documentation/
 *   VTPASS_API_KEY, VTPASS_SECRET_KEY, VTPASS_PUBLIC_KEY   from the VTpass profile, API Keys tab
 *   VTPASS_LIVE    "true" for a live account, on the live site only; anything else uses the VTpass sandbox, whose tokens aren't real
 */

const env = (name: string) => (process.env[name] || "").trim();
export const vtpassLive = () => env("VTPASS_LIVE") === "true";
export const vtpassConfigured = () =>
  Boolean(env("VTPASS_API_KEY") && env("VTPASS_SECRET_KEY") && env("VTPASS_PUBLIC_KEY")) && vtpassLive() === onLiveSite();

type Reply = Record<string, any>;

/** Sends one request. Throws only when there was no answer at all. */
async function send(path: string, body?: Record<string, unknown>, live = vtpassLive(), headers: Record<string, string> = {}): Promise<{ status: number; raw: string }> {
  const res = await fetch(`https://${live ? "" : "sandbox."}vtpass.com/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      accept: "application/json", "content-type": "application/json", "api-key": env("VTPASS_API_KEY"),
      ...(body ? { "secret-key": env("VTPASS_SECRET_KEY") } : { "public-key": env("VTPASS_PUBLIC_KEY") }),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  return { status: res.status, raw: await res.text() };
}

/** Returns VTpass's answer, or null when there wasn't a readable one (which never means "not sold"). */
async function call(path: string, body?: Record<string, unknown>): Promise<Reply | null> {
  try {
    const { status, raw } = await send(path, body);
    try {
      const data = JSON.parse(raw);
      if (data && typeof data === "object") return data;
    } catch { /* reported below */ }
    console.error(`[vtpass] ${path}: HTTP ${status}, not JSON`);
    return null;
  } catch (e) {
    console.error(`[vtpass] ${path}:`, e instanceof Error ? e.message : e);
    return null;
  }
}

export type MeterType = "prepaid" | "postpaid";
export type Holder = { name: string; address: string; minNaira: number };

/** What the company says about a customer number: null when it doesn't know it, "unavailable" when it can't be asked. */
export async function identify(fields: { serviceID: string; billersCode: string; type?: string }, path = "merchant-verify"): Promise<Reply | null | "unavailable"> {
  const r = await call(path, fields);
  if (!r || ["030", "034", "035", "083", "087"].includes(String(r.code))) return "unavailable";
  const c = r.content;
  return ["000", "020"].includes(String(r.code)) && c?.Customer_Name && !c.error && c.WrongBillersCode !== true ? c : null;
}

/** Who the Disco says owns the meter. */
export async function lookupMeter(serviceID: string, meterNumber: string, type: MeterType): Promise<Holder | null | "unavailable"> {
  const c = await identify({ serviceID, billersCode: meterNumber, type });
  if (!c || c === "unavailable") return c as null | "unavailable";
  return { name: String(c.Customer_Name), address: String(c.Address || ""), minNaira: Number(c.Min_Purchase_Amount) || 0 };
}

/** Money left in ENA's VTpass wallet, in naira, or null when it can't be read. */
export async function walletBalance(): Promise<number | null> {
  const n = Number((await call("balance"))?.contents?.balance);
  return Number.isFinite(n) ? n : null;
}

/** VTpass's raw answer to a request, for finding out why it can't be used. Never includes a key. */
export async function diagnose(path: string, body?: Record<string, unknown>): Promise<{ status: number | null; answer: string }> {
  const keys = ["VTPASS_API_KEY", "VTPASS_PUBLIC_KEY", "VTPASS_SECRET_KEY"].map(env).filter(Boolean);
  const clean = (s: string) => keys.reduce((t, k) => t.replaceAll(k, "[key]"), s).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  try {
    const { status, raw } = await send(path, body);
    return { status, answer: clean(raw) };
  } catch (e) {
    const cause = e instanceof Error ? `${e.message} ${(e.cause as any)?.code ?? ""}` : String(e);
    return { status: null, answer: clean(cause) };
  }
}

/**
 * Why VTpass refuses the keys: whether they belong to the other account (asked with a wallet
 * request, which changes nothing), and whether each looks like the key it should be.
 */
export async function keyClues() {
  const other = await send("balance", undefined, !vtpassLive()).catch(() => null);
  // The same request with one key made up. A different answer means VTpass knows the real one.
  const short = (r: { status: number; raw: string } | null) => (r ? `${r.status} ${r.raw.slice(0, 80)}` : "no answer");
  const madeUp = async (name: string, value: string) => short(await send("balance", undefined, vtpassLive(), { [name]: value }).catch(() => null));
  const looks = (name: string, prefix: string) => {
    const v = env(name);
    return v.startsWith(prefix) ? "ok" : /^(PK_|SK_)/.test(v) ? "this is a different key" : /["'\s]/.test(v) ? "has quotes or spaces in it" : `doesn't start with ${prefix}`;
  };
  return {
    acceptedBy: other?.status === 200 && /"balance"/.test(other.raw) ? (vtpassLive() ? "the test account" : "the real account") : "neither account",
    withMadeUpApiKey: await madeUp("api-key", "0".repeat(32)),
    withMadeUpPublicKey: await madeUp("public-key", `PK_${"0".repeat(60)}`),
    VTPASS_API_KEY: /^(PK_|SK_)/.test(env("VTPASS_API_KEY")) ? "this is a different key" : `${env("VTPASS_API_KEY").length} characters`,
    VTPASS_PUBLIC_KEY: looks("VTPASS_PUBLIC_KEY", "PK_"),
    VTPASS_SECRET_KEY: looks("VTPASS_SECRET_KEY", "SK_"),
  };
}

/** VTpass needs an ID that starts with the Lagos date and time as YYYYMMDDHHmm. */
export function requestId(reference: string, now = new Date()): string {
  return new Date(now.getTime() + 3_600_000).toISOString().replace(/\D/g, "").slice(0, 12) + reference.replace(/[^A-Za-z0-9]/g, "") + crypto.randomUUID().slice(0, 4);
}

export type Plan = { code: string; name: string; kobo: number };

/** The plans VTpass sells for a service, cheapest first, or null when it can't be asked. */
export async function listPlans(serviceID: string): Promise<Plan[] | null> {
  const c = (await call(`service-variations?serviceID=${encodeURIComponent(serviceID)}`))?.content;
  const rows = c?.variations ?? c?.varations; // VTpass sends both spellings
  if (!Array.isArray(rows)) return null;
  const plans = new Map<string, Plan | null>();
  for (const v of rows) {
    const code = String(v?.variation_code ?? ""), kobo = Math.round(Number(v?.variation_amount) * 100);
    if (!code || !(kobo > 0) || /^no$/i.test(String(v.fixedPrice ?? ""))) continue;
    // VTpass sometimes lists one code at two prices. We couldn't know which one it would charge us, so it isn't sold.
    const seen = plans.get(code);
    plans.set(code, seen === undefined || seen?.kobo === kobo ? { code, name: String(v.name ?? code).trim(), kobo } : null);
  }
  return [...plans.values()].filter((p): p is Plan => p !== null).sort((a, b) => a.kobo - b.kobo);
}

export type Pin = { pin: string; serial: string; expires: string };
export type Sale = { state: "delivered"; token: string; units: string; pins: Pin[] } | { state: "refused"; code: string } | { state: "unknown"; code: string };

// Codes VTpass gives when nothing was sold. Every other answer, and silence, may still be a sale.
// 019 is for one number or meter buying twice within 30 seconds: VTpass refuses the second for good (checked 2026-12-24).
const REFUSED = ["010", "011", "012", "013", "016", "017", "018", "019", "021", "022", "023", "024", "027", "028", "030", "031", "032", "034", "035", "040", "085", "087", "091"];

/** Exam and internet PINs. Each service names these fields differently too. */
function readPins(r: Reply): Pin[] {
  const s = (v: unknown) => String(v ?? "").trim();
  const cards = (Array.isArray(r.cards) ? r.cards : []).map((c: Reply) => ({ pin: s(c?.Pin ?? c?.pin), serial: s(c?.Serial ?? c?.serialNumber ?? c?.serial), expires: s(c?.expiresOn) })).filter((c) => c.pin);
  if (cards.length) return cards;
  const loose = Array.isArray(r.tokens) && r.tokens.length ? r.tokens : [r.Pin ?? r.pin ?? /(?:pin|token)\s*:\s*([\w-]+)/i.exec(s(r.purchased_code))?.[1]];
  return loose.map((t: unknown) => ({ pin: s(t).replace(/^\D*:\s*/, ""), serial: "", expires: "" })).filter((p) => /\d{6}/.test(p.pin));
}

function read(r: Reply | null): Sale {
  const code = String(r?.code ?? "none");
  if (!r) return { state: "unknown", code };
  if (REFUSED.includes(code)) return { state: "refused", code };
  if (code !== "000" || r.content?.transactions?.status !== "delivered") return { state: "unknown", code };
  // Each Disco names these fields differently.
  const raw = [r.token, r.Token, r.mainToken, r.purchased_code].find((v) => /\d{4}/.test(String(v ?? "")));
  const digits = String(raw ?? "").replace(/\D/g, "");
  const units = [r.units, r.Units, r.PurchasedUnits, r.mainTokenUnits].find((v) => parseFloat(String(v ?? "")) > 0);
  return { state: "delivered", token: digits.length === 20 ? digits.replace(/(\d{4})(?=\d)/g, "$1-") : digits, units: units ? String(parseFloat(String(units))) : "", pins: readPins(r) };
}

/** Buys something. `fields` is what the service needs besides the request ID. */
export const pay = async (id: string, fields: Record<string, unknown>) => read(await call("pay", { request_id: id, ...fields }));

export const buy = (o: { requestId: string; serviceID: string; meterNumber: string; type: MeterType; naira: number; phone: string }) =>
  pay(o.requestId, { serviceID: o.serviceID, billersCode: o.meterNumber, variation_code: o.type, amount: o.naira, phone: o.phone });

/**
 * Asks what became of a purchase. Only 016 (failed) and 040 (reversed) are about the purchase itself. Any other
 * refusal may only be about the question (a wrong key, a blocked address), so it proves nothing: "unknown".
 * Code 015 means VTpass never received the purchase.
 */
export async function requery(id: string): Promise<Sale> {
  const sale = read(await call("requery", { request_id: id }));
  return sale.state === "refused" && !["016", "040"].includes(sale.code) ? { state: "unknown", code: sale.code } : sale;
}
