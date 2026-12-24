import { onLiveSite } from "./shop.mts";

/*
 * VTpass, the supplier of Disco prepaid tokens. https://vtpass.com/documentation/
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

/** Who the Disco says owns the meter: null when it has no such meter, "unavailable" when it can't be asked. */
export async function lookupMeter(serviceID: string, meterNumber: string, type: MeterType): Promise<Holder | null | "unavailable"> {
  const r = await call("merchant-verify", { serviceID, billersCode: meterNumber, type });
  if (!r || ["030", "034", "035", "083", "087"].includes(String(r.code))) return "unavailable";
  const c = r.content;
  if (!["000", "020"].includes(String(r.code)) || !c?.Customer_Name || c.error || c.WrongBillersCode === true) return null;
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

export type Sale = { state: "delivered"; token: string; units: string } | { state: "refused"; code: string } | { state: "unknown"; code: string };

// Codes VTpass gives when nothing was sold. Every other answer, and silence, may still be a sale.
const REFUSED = ["010", "011", "012", "013", "016", "017", "018", "021", "022", "023", "024", "027", "028", "030", "031", "032", "034", "035", "040", "085", "087", "091"];

function read(r: Reply | null): Sale {
  const code = String(r?.code ?? "none");
  if (!r) return { state: "unknown", code };
  if (REFUSED.includes(code)) return { state: "refused", code };
  if (code !== "000" || r.content?.transactions?.status !== "delivered") return { state: "unknown", code };
  // Each Disco names these fields differently.
  const raw = [r.token, r.Token, r.mainToken, r.purchased_code].find((v) => /\d{4}/.test(String(v ?? "")));
  const digits = String(raw ?? "").replace(/\D/g, "");
  const units = [r.units, r.Units, r.PurchasedUnits, r.mainTokenUnits].find((v) => parseFloat(String(v ?? "")) > 0);
  return { state: "delivered", token: digits.length === 20 ? digits.replace(/(\d{4})(?=\d)/g, "$1-") : digits, units: units ? String(parseFloat(String(units))) : "" };
}

export const buy = async (o: { requestId: string; serviceID: string; meterNumber: string; type: MeterType; naira: number; phone: string }) =>
  read(await call("pay", { request_id: o.requestId, serviceID: o.serviceID, billersCode: o.meterNumber, variation_code: o.type, amount: o.naira, phone: o.phone }));

/** Asks what became of a purchase. Code 015 means VTpass never received it. */
export const requery = async (id: string) => read(await call("requery", { request_id: id }));
