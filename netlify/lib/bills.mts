import { supplierReady, type BillKind } from "./disco.mts";
import { maskName } from "./holder.mts";
import { fail, isEmail, text } from "./http.mts";
import { identify, listPlans, type Plan } from "./vtpass.mts";

/*
 * Airtime, data, TV, internet and exam PINs from VTpass. Paying and supplying work as for Disco tokens: see disco.mts.
 *   BILLS_FEES   what ENA adds to each purchase in naira, by kind, set by the owner: "airtime=0, data=0, tv=100"
 *                A kind that isn't listed isn't sold.
 * Not here on purpose: Showmax (Apple allows digital vouchers only through its own payments), bank
 * transfers and insurance (they need licences and forms of their own). See ena-point-app/bills.md.
 */

type Service = { id: string; kind: BillKind; name: string; account: "phone" | "card" | "smile" | "jamb" | "none"; pin?: boolean };
export const SERVICES: Service[] = [
  { id: "mtn", kind: "airtime", name: "MTN", account: "phone" },
  { id: "airtel", kind: "airtime", name: "Airtel", account: "phone" },
  { id: "glo", kind: "airtime", name: "Glo", account: "phone" },
  { id: "etisalat", kind: "airtime", name: "T2 (9mobile)", account: "phone" },
  { id: "mtn-data", kind: "data", name: "MTN", account: "phone" },
  { id: "airtel-data", kind: "data", name: "Airtel", account: "phone" },
  { id: "glo-data", kind: "data", name: "Glo", account: "phone" },
  { id: "etisalat-data", kind: "data", name: "T2 (9mobile)", account: "phone" },
  { id: "dstv", kind: "tv", name: "DStv", account: "card" },
  { id: "gotv", kind: "tv", name: "GOtv", account: "card" },
  { id: "startimes", kind: "tv", name: "StarTimes", account: "card" },
  { id: "smile-direct", kind: "internet", name: "Smile", account: "smile" },
  { id: "spectranet", kind: "internet", name: "Spectranet", account: "phone", pin: true },
  { id: "waec", kind: "exam", name: "WAEC result checker", account: "none", pin: true },
  { id: "waec-registration", kind: "exam", name: "WAEC registration", account: "none", pin: true },
  { id: "jamb", kind: "exam", name: "JAMB", account: "jamb", pin: true },
];
const KINDS: BillKind[] = ["airtime", "data", "tv", "internet", "exam"];
const WORDS: Record<BillKind, string> = { airtime: " airtime", data: " data", tv: "", internet: "", exam: " PIN" };
/** "MTN airtime", "DStv", "JAMB PIN". */
export const titleOf = (s: Service) => s.name + WORDS[s.kind];

export const MIN_AIRTIME_NAIRA = 50;
export const MAX_AIRTIME_NAIRA = 50000;

export function billFees(): Partial<Record<BillKind, number>> {
  const fees: Partial<Record<BillKind, number>> = {};
  for (const part of (process.env.BILLS_FEES || "").split(/[,;]/)) {
    const m = /^\s*([a-z]+)\s*[=:]\s*(\d{1,4})\s*$/i.exec(part);
    const kind = m?.[1].toLowerCase() as BillKind;
    if (m && KINDS.includes(kind)) fees[kind] = Number(m[2]);
  }
  return fees;
}

/** The service, if it is on sale now. */
export function findService(id: unknown): Service | null {
  const s = SERVICES.find((x) => x.id === id);
  return s && supplierReady() && billFees()[s.kind] !== undefined ? s : null;
}

/** What the app may offer, or null when nothing is on sale. */
export function billsOnSale() {
  const fees = billFees();
  const kinds = supplierReady() ? KINDS.filter((k) => fees[k] !== undefined) : [];
  return kinds.length ? {
    minAirtime: MIN_AIRTIME_NAIRA, maxAirtime: MAX_AIRTIME_NAIRA,
    kinds: kinds.map((kind) => ({
      kind, feeKobo: fees[kind]! * 100,
      services: SERVICES.filter((s) => s.kind === kind).map(({ id, name, account }) => ({ id, name, account })),
    })),
  } : null;
}

/** 0803 000 0000, +234 803 000 0000 and 803 000 0000 are the same phone; anything else is "". */
export function nigerianPhone(value: unknown): string {
  const m = /^(?:\+?234|0)?([789]\d{9})$/.exec(text(value, 30).replace(/[\s()-]/g, ""));
  return m ? `0${m[1]}` : "";
}

const saved = new Map<string, { at: number; plans: Plan[] }>();
/** Plans change rarely, so an answer is kept for five minutes. */
export async function plansFor(s: Service): Promise<Plan[] | null> {
  const kept = saved.get(s.id);
  if (kept && Date.now() - kept.at < 5 * 60_000) return kept.plans;
  const plans = await listPlans(s.id);
  if (plans?.length) saved.set(s.id, { at: Date.now(), plans });
  return plans;
}
export const forgetPlans = () => saved.clear();

/** What VTpass is sent to buy this, besides the request ID. */
export function payFields(s: Service, o: { account: string; phone: string; plan: Plan | null; kobo: number; renew: boolean }): Record<string, unknown> {
  const amount = o.kobo / 100;
  if (s.kind === "airtime") return { serviceID: s.id, amount, phone: o.account };
  const packs = s.id === "dstv" || s.id === "gotv";
  return {
    serviceID: s.id, amount, phone: o.phone, ...(o.account ? { billersCode: o.account } : {}),
    ...(o.renew ? { subscription_type: "renew" } : { variation_code: o.plan!.code, ...(packs ? { subscription_type: "change" } : {}) }),
    ...(s.pin && s.id !== "jamb" ? { quantity: 1 } : {}),
  };
}

export type Renewal = { name: string; kobo: number };
export type Found = { account: string; holder: string; renewal: Renewal | null };

/** Checks the number something is bought for. JAMB needs the plan's code to do that. */
async function findAccount(s: Service, typed: unknown, planCode: string): Promise<Found | Response> {
  const away = () => fail(`${s.name} isn't answering right now, so we haven't taken a payment. Please try again in a few minutes.`, 503);
  if (s.account === "none") return { account: "", holder: "", renewal: null };
  if (s.account === "phone") {
    const account = nigerianPhone(typed);
    return account ? { account, holder: "", renewal: null } : fail("Enter a Nigerian phone number, such as 0803 000 0000.");
  }
  const raw = text(typed, 200).replace(/\s/g, "");
  if (s.account === "smile") {
    if (/^\d{8,12}$/.test(raw)) return { account: raw, holder: "", renewal: null };
    if (!isEmail(raw)) return fail("Enter the email on the Smile account, or the Smile account number.");
    const c = await identify({ serviceID: s.id, billersCode: raw }, "merchant-verify/smile/email");
    if (c === "unavailable") return away();
    const list = c?.AccountList?.Account ?? c?.AccountList;
    const ids = [...new Set((Array.isArray(list) ? list : [list]).map((a: any) => String(a?.AccountId ?? "")).filter(Boolean))];
    if (!c || !ids.length) return fail("Smile has no account with that email. Check it, or type the Smile account number.", 404);
    if (ids.length > 1) return fail("That email has more than one Smile account. Type the Smile account number instead.", 409);
    return { account: ids[0], holder: maskName(String(c.Customer_Name)), renewal: null };
  }
  const account = raw.replace(/-/g, "");
  const jamb = s.account === "jamb";
  if (!(jamb ? /^\d{10}$/ : /^\d{8,14}$/).test(account)) return fail(jamb ? "The JAMB profile code has 10 digits." : "The smartcard or IUC number should be 8 to 14 digits.");
  const c = await identify({ serviceID: s.id, billersCode: account, ...(jamb ? { type: planCode } : {}) });
  if (c === "unavailable") return away();
  if (!c) return fail(jamb ? "JAMB has no profile with that code. Check the number." : `${s.name} has no decoder with that number. Check the number and the company.`, 404);
  const due = Math.round(Number(c.Renewal_Amount) * 100);
  return { account, holder: maskName(String(c.Customer_Name)), renewal: due > 0 ? { name: String(c.Current_Bouquet || "Current package"), kobo: due } : null };
}

export type Quote = Found & { service: Service; plan: Plan | null; planName: string; renew: boolean; kobo: number; feeKobo: number; totalKobo: number };

/**
 * Checks a purchase from start to end: the number, the plan and the price, all from VTpass and never from the browser.
 * The review step and the payment step both use this, so what is paid is what was shown.
 * With `find`, a decoder is only looked up, so the customer can then choose between renewing and another package.
 */
export async function quoteBill(body: Record<string, unknown> | null): Promise<Quote | Response> {
  const service = findService(body?.service);
  if (!service) return fail("We can't sell that yet.", 503);
  const feeKobo = billFees()[service.kind]! * 100;
  const done = (found: Found, kobo: number, plan: Plan | null, planName: string, renew = false): Quote =>
    ({ ...found, service, plan, planName, renew, kobo, feeKobo, totalKobo: kobo + feeKobo });

  if (service.kind === "airtime") {
    const found = await findAccount(service, body?.account, "");
    if (found instanceof Response) return found;
    const naira = Number(body?.amountNaira);
    if (!Number.isInteger(naira) || naira < MIN_AIRTIME_NAIRA || naira > MAX_AIRTIME_NAIRA) {
      return fail(`Enter an amount between ₦${MIN_AIRTIME_NAIRA} and ₦${MAX_AIRTIME_NAIRA.toLocaleString("en-NG")}, in whole naira.`);
    }
    return done(found, naira * 100, null, "");
  }

  if (service.kind === "tv" && (body?.renew === true || body?.find === true)) {
    const found = await findAccount(service, body?.account, "");
    if (found instanceof Response) return found;
    if (body?.find === true) return done(found, 0, null, "");
    if (!found.renewal) return fail(`${service.name} didn't send a renewal price for this decoder. Please choose a package instead.`, 409);
    return done(found, found.renewal.kobo, null, found.renewal.name, true);
  }

  const plans = await plansFor(service);
  if (!plans) return fail(`We can't read ${service.name}'s plans right now. Please try again in a few minutes.`, 503);
  const plan = plans.find((p) => p.code === body?.plan);
  if (!plan) return fail("That plan isn't on sale any more. Please choose another.", 409);
  const found = await findAccount(service, body?.account, plan.code);
  return found instanceof Response ? found : done(found, plan.kobo, plan, plan.name);
}
