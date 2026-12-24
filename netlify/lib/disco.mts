import { db, fail, json, reference } from "./http.mts";
import { receipt, sendEmail } from "./email.mts";
import { logEvent, type OrderRow } from "./payments.mts";
import { initialize, isPaystackTestKey, paystackSecret } from "./paystack.mts";
import { onLiveSite } from "./shop.mts";
import { buy, pay, requery, requestId, vtpassConfigured, vtpassLive, walletBalance, type MeterType, type Pin, type Sale } from "./vtpass.mts";

/*
 * Electricity tokens for Disco meters (Ikeja, Abuja, Eko...), bought from VTpass after the
 * customer has paid. ENA's own meters don't use this: see settle() in payments.mts.
 * Airtime, data, TV, internet and exam PINs (bills.mts) are paid for and supplied by the same
 * steps, so the rule "ask, never send twice" is written once.
 *   DISCO_FEE_NAIRA   what ENA adds to each purchase, set by the owner. Sales stay off until it is set.
 *
 * An order's supply state lives in metadata.disco:
 *   queued   paid, nothing bought (new, or the supplier refused and we try again)
 *   buying   a purchase was sent and its result isn't known. It is only ever asked about, never sent again
 *   delivered / stuck (a person has to look at it)
 */

export const DISCOS = [
  { id: "abuja-electric", name: "Abuja Electric (AEDC)" },
  { id: "ikeja-electric", name: "Ikeja Electric" },
  { id: "eko-electric", name: "Eko Electric (EKEDC)" },
  { id: "ibadan-electric", name: "Ibadan Electric (IBEDC)" },
  { id: "enugu-electric", name: "Enugu Electric (EEDC)" },
  { id: "portharcourt-electric", name: "Port Harcourt Electric (PHED)" },
  { id: "benin-electric", name: "Benin Electric (BEDC)" },
  { id: "kaduna-electric", name: "Kaduna Electric" },
  { id: "kano-electric", name: "Kano Electric (KEDCO)" },
  { id: "jos-electric", name: "Jos Electric (JED)" },
  { id: "yola-electric", name: "Yola Electric (YEDC)" },
  { id: "aba-electric", name: "Aba Power" },
];
/*
 * In VTpass's test system on 2026-12-24 every Aba purchase failed and Kano's came back without a token.
 * The live site doesn't sell these until a real purchase has worked; then the owner adds the id to
 *   DISCO_PROVEN   for example "kano-electric" or "kano-electric, aba-electric"
 */
const UNPROVEN = ["aba-electric", "kano-electric"];
export const discosOnSale = () => {
  const proven = (process.env.DISCO_PROVEN || "").split(/[\s,;]+/);
  return DISCOS.filter((d) => !onLiveSite() || !UNPROVEN.includes(d.id) || proven.includes(d.id));
};
export const findDisco = (id: unknown) => discosOnSale().find((d) => d.id === id);

export const MIN_DISCO_NAIRA = 1000;
export const MAX_DISCO_NAIRA = 200000;
const STAFF_EMAIL = "info@enapoint.com";
const MAX_REFUSALS = 5;

/** ENA's fee per purchase in naira, or null until the owner sets one. */
export function discoFee(): number | null {
  const raw = (process.env.DISCO_FEE_NAIRA || "").trim();
  return /^\d{1,4}$/.test(raw) ? Number(raw) : null;
}

/** On only when real money buys the real thing, or test money buys from the sandbox. Never a mix. */
export const supplierReady = () => Boolean(paystackSecret()) && vtpassConfigured() && vtpassLive() === !isPaystackTestKey();
export const discoEnabled = () => supplierReady() && discoFee() !== null;

/** Whether an order is filled by VTpass: a Disco token, or a bill. */
export const isSupplied = (o: { purpose: string }) => o.purpose === "disco-token" || o.purpose === "bill";

/** The settings still to add or fix before Disco sales can start. Names only, never values. */
export function discoMissing(): string[] {
  const set = (name: string) => Boolean((process.env[name] || "").trim());
  const live = onLiveSite();
  return [
    ...["VTPASS_API_KEY", "VTPASS_PUBLIC_KEY", "VTPASS_SECRET_KEY"].filter((name) => !set(name)),
    ...(vtpassLive() === live ? [] : [live ? "VTPASS_LIVE must be true here" : "VTPASS_LIVE must not be true here"]),
    ...(!set("PAYSTACK_SECRET_KEY") ? ["PAYSTACK_SECRET_KEY"] : paystackSecret() ? [] : [`PAYSTACK_SECRET_KEY must be a ${live ? "live" : "test"} key here`]),
    ...(discoFee() === null ? ["DISCO_FEE_NAIRA (a plain number)"] : []),
  ];
}

/** Whether the supplier can fill an order of this size now, so nobody pays for a token we can't buy. */
export async function canSupply(naira: number): Promise<boolean> {
  const balance = await walletBalance();
  if (balance === null) return false;
  const [{ owed }] = await db().sql<{ owed: number }>`
    SELECT COALESCE(SUM(amount_kobo - service_charge_kobo), 0)::float / 100 AS owed FROM orders
    WHERE purpose IN ('disco-token', 'bill') AND status = 'paid' AND metadata->'disco'->>'state' = 'queued'`;
  return balance - owed >= naira;
}

export type BillKind = "airtime" | "data" | "tv" | "internet" | "exam";
export type Supply = {
  id: string; name: string; holder: string; state?: "queued" | "buying" | "delivered" | "stuck";
  requestId?: string; refusals?: number; checkedAt?: string; startedAt?: string; token?: string; units?: string;
  /** Electricity only. */
  type?: MeterType;
  /** Bills only: what was bought, for which number, and what VTpass is sent. */
  kind?: BillKind; account?: string; plan?: string; fields?: Record<string, unknown>; needsPin?: boolean; pins?: Pin[];
};
export const accountOf = (o: OrderRow) => o.meter_number || supplyOf(o).account || "";
export const supplyOf = (o: OrderRow) => o.metadata?.disco as Supply;

/** Moves an order from one supply state to the next. Only one caller can win each move. */
async function move(order: OrderRow, from: string, change: Partial<Supply>): Promise<OrderRow | null> {
  const [row] = await db().sql<OrderRow>`
    UPDATE orders SET metadata = jsonb_set(metadata, '{disco}', (metadata->'disco') || ${JSON.stringify(change)}::jsonb)
    WHERE id = ${order.id} AND status = 'paid' AND metadata->'disco'->>'state' = ${from}
      AND COALESCE(metadata->'disco'->>'checkedAt', '') = ${supplyOf(order).checkedAt ?? ""}
    RETURNING *`;
  return row ?? null;
}

async function tellStaff(order: OrderRow, title: string, notes: string[]) {
  const s = supplyOf(order);
  const m = receipt(title, [["Order", order.reference], [s.kind ? "Service" : "Disco", s.name], [s.kind ? "For" : "Meter", accountOf(order)], ["Value", `₦${faceNaira(order).toLocaleString("en-NG")}`], ["VTpass request", s.requestId || "none"]], notes);
  await sendEmail(STAFF_EMAIL, `${title}: ${order.reference}`, m.html, m.text);
}

const faceNaira = (o: OrderRow) => (o.amount_kobo - o.service_charge_kobo) / 100;
const now = () => new Date().toISOString();

const DONE: Record<BillKind, string> = {
  airtime: "Your airtime has been sent", data: "Your data has been sent", tv: "Your TV subscription is paid",
  internet: "Your internet plan is paid", exam: "Your exam PIN is ready",
};
async function billReceipt(order: OrderRow) {
  const s = supplyOf(order);
  const title = DONE[s.kind!];
  const rows: [string, string][] = [
    ...(s.pins ?? []).flatMap((p): [string, string][] => [["PIN", p.pin], ...(p.serial ? [["Serial number", p.serial] as [string, string]] : []), ...(p.expires ? [["Use before", p.expires] as [string, string]] : [])]),
    ["Service", s.name], ...(s.plan ? [["Plan", s.plan] as [string, string]] : []), ...(s.account ? [["For", s.account] as [string, string]] : []),
    ["Paid", `₦${(order.amount_kobo / 100).toLocaleString("en-NG")}`], ["Reference", order.reference],
  ];
  const m = receipt(title, rows, [s.pins ? "Keep the PIN private. Anyone who has it can use it." : "Keep the reference in case you need help."]);
  await sendEmail(order.email, `${title} ${order.reference}`, m.html, m.text);
}

async function finish(order: OrderRow, sale: Sale): Promise<void> {
  const s = supplyOf(order);
  // "Delivered" without the token or PIN the customer paid for isn't finished: it is asked about again below.
  const complete = sale.state === "delivered" && (s.kind ? !s.needsPin || sale.pins.length > 0 : Boolean(sale.token) || s.type === "postpaid");
  if (sale.state === "delivered" && complete) {
    const got = s.kind ? (s.needsPin ? { pins: sale.pins } : {}) : { token: sale.token, units: sale.units };
    const done = await move(order, "buying", { state: "delivered", ...got, checkedAt: now() });
    if (!done) return;
    await logEvent(order, "vtpass", "delivered", { requestId: s.requestId });
    if (s.kind) return billReceipt(done);
    const m = receipt(sale.token ? "Your electricity token" : "Your electricity bill is paid", [
      ...(sale.token ? [["Token", sale.token] as [string, string]] : []),
      ...(sale.units ? [["Units", `${sale.units} kWh`] as [string, string]] : []),
      ["Meter", order.meter_number], ["Disco", s.name], ["Paid", `₦${(order.amount_kobo / 100).toLocaleString("en-NG")}`], ["Reference", order.reference],
    ], [sale.token ? "Type the 20 digits into your meter, then press Enter. The token works only on this meter." : "Your Disco has recorded the payment."]);
    await sendEmail(order.email, `${sale.token ? "Your electricity token" : "Electricity bill paid"} ${order.reference}`, m.html, m.text);
    return;
  }
  if (sale.state === "refused") {
    const refusals = (s.refusals ?? 0) + 1;
    const stuck = refusals >= MAX_REFUSALS;
    const row = await move(order, "buying", { state: stuck ? "stuck" : "queued", refusals, checkedAt: now() });
    if (!row) return;
    await logEvent(order, "vtpass", "refused", { requestId: s.requestId, code: sale.code });
    // 019 only means the same number or meter bought something seconds ago, so staff needn't hear about the first one.
    if ((refusals === 1 && sale.code !== "019") || stuck) {
      await tellStaff(row, s.kind ? (stuck ? "Bill needs a person" : "Bill refused") : stuck ? "Disco token needs a person" : "Disco token refused", [
        `VTpass answered with code ${sale.code}${sale.code === "018" ? " (the VTpass wallet is low: add money)" : ""}. Nothing was bought.`,
        stuck ? "We have stopped trying. Contact VTpass, then the customer." : "The site tries again by itself.",
      ]);
    }
    return;
  }
  const waited = Date.now() - new Date(s.startedAt ?? 0).getTime();
  // Never received, long after it was sent: nothing was bought, so it is safe to send a new one.
  if (sale.code === "015" && waited > 10 * 60_000) return finish(order, { state: "refused", code: "015" });
  const stuck = waited > 60 * 60_000;
  const row = await move(order, "buying", { state: stuck ? "stuck" : "buying", checkedAt: now() });
  if (row && stuck) {
    await logEvent(order, "vtpass", "stuck", { requestId: s.requestId, code: sale.code });
    await tellStaff(row, s.kind ? "Bill needs a person" : "Disco token needs a person", ["VTpass hasn't confirmed this purchase after an hour. It may have been sold, so ask VTpass about the request above before buying it again or paying the customer back."]);
  }
}

/** Takes a paid order one step further: buys what was paid for, or asks what became of the purchase. */
export async function supply(order: OrderRow): Promise<void> {
  const s = supplyOf(order);
  if (!isSupplied(order) || order.status !== "paid" || !supplierReady()) return;
  // An order paid for with test money must never get a real token, even if live keys are added later.
  if (Boolean(order.metadata?.live) !== vtpassLive()) return;
  if (s.state === "buying") {
    if (Date.now() - new Date(s.checkedAt ?? 0).getTime() < 10_000) return;
    return finish(order, await requery(s.requestId!));
  }
  if (s.state !== "queued") return;
  // Wait longer after each refusal: 2, 4, 8, 16 minutes.
  if (s.refusals && Date.now() - new Date(s.checkedAt ?? 0).getTime() < 2 ** s.refusals * 60_000) return;
  // The request ID is saved before the purchase is sent, so a crash leaves something to ask about.
  const claimed = await move(order, "queued", { state: "buying", requestId: requestId(order.reference), startedAt: now(), checkedAt: now() });
  if (!claimed) return;
  const c = supplyOf(claimed);
  await finish(claimed, c.kind ? await pay(c.requestId!, c.fields!)
    : await buy({ requestId: c.requestId!, serviceID: c.id, meterNumber: order.meter_number, type: c.type!, naira: faceNaira(order), phone: order.phone }));
}

/** Records an order for something VTpass supplies and opens its Paystack page. Everything must have been checked first. */
export async function openSupplied(req: Request, o: { purpose: "disco-token" | "bill"; email: string; phone: string; meterNumber: string; kobo: number; feeKobo: number; supply: Supply; productName?: string }): Promise<Response> {
  const sql = db().sql;
  const ref = reference("ENA", 10);
  const [order] = await sql<OrderRow>`
    INSERT INTO orders (reference, email, phone, meter_number, purpose, amount_kobo, service_charge_kobo, units_kwh_milli, provider, metadata)
    VALUES (${ref}, ${o.email}, ${o.phone}, ${o.meterNumber}, ${o.purpose}, ${o.kobo + o.feeKobo}, ${o.feeKobo}, 0, 'paystack',
            ${JSON.stringify({ disco: o.supply, live: vtpassLive(), productName: o.productName })}::jsonb)
    RETURNING *`;
  const page = await initialize({
    email: o.email, amountKobo: order.amount_kobo, reference: ref,
    callbackUrl: `${new URL(req.url).origin}/pay/return.html?reference=${encodeURIComponent(ref)}`,
    metadata: { purpose: o.purpose, service: o.supply.id, ...(o.meterNumber ? { meterNumber: o.meterNumber } : {}) },
  });
  if (!page.url) {
    await sql`UPDATE orders SET status = 'failed' WHERE id = ${order.id}`;
    await logEvent(order, "paystack", "initialize-failed", { httpStatus: page.status, message: page.message });
    return fail("We couldn't reach the payment provider just now. Please try again in a moment.", 502);
  }
  await sql`UPDATE orders SET authorization_url = ${page.url} WHERE id = ${order.id}`;
  await logEvent(order, "paystack", "initialized", { amountKobo: order.amount_kobo });
  return json({ reference: ref, authorizationUrl: page.url }, 201);
}

/** Marks a Disco or bill order paid and buys it. Returns true when this call settled it. */
export async function settleDisco(order: OrderRow, details: Record<string, unknown>, paymentRef: string, log: unknown): Promise<boolean> {
  const [row] = await db().sql<OrderRow>`
    UPDATE orders SET status = 'paid', paid_at = now(), provider_ref = ${paymentRef},
      metadata = jsonb_set(metadata || ${JSON.stringify(details)}::jsonb, '{disco,state}', '"queued"')
    WHERE id = ${order.id} AND status IN ('pending', 'processing')
    RETURNING *`;
  if (!row) return false;
  await logEvent(row, "paystack", "settled", log);
  await supply(row).catch((e) => console.error("[disco] supply:", e instanceof Error ? e.message : e));
  return true;
}

/** Works through paid orders still waiting for what they bought. */
export async function supplyWaiting(): Promise<number> {
  if (!supplierReady()) return 0;
  const orders = await db().sql<OrderRow>`
    SELECT * FROM orders WHERE purpose IN ('disco-token', 'bill') AND status = 'paid' AND metadata->'disco'->>'state' IN ('queued', 'buying')
    ORDER BY random() LIMIT 20`;
  await Promise.allSettled(orders.map(supply));
  return orders.length;
}

/**
 * Staff's "Check and try again" on an order that needs a person. VTpass is always asked about the last purchase
 * first, and a new one is sent only when it says that one sold nothing, so this can't buy a token twice.
 */
export async function recheck(order: OrderRow): Promise<"delivered" | "trying" | "unknown" | "refused"> {
  const s = supplyOf(order);
  if (order.status !== "paid" || !supplierReady() || Boolean(order.metadata?.live) !== vtpassLive()) return "refused";
  if (s.state === "delivered") return "delivered";
  if (s.state !== "stuck") return "trying";
  const last = await requery(s.requestId!);
  if (last.state === "unknown" && last.code !== "015") return "unknown";
  const open = await move(order, "stuck", { state: "buying", checkedAt: now() });
  if (!open) return "trying";
  await logEvent(order, "console", "disco-recheck", { requestId: s.requestId, answer: last.state });
  if (last.state === "delivered") await finish(open, last);
  else {
    const again = await move(open, "buying", { state: "queued", refusals: 0 });
    if (again) await supply(again);
  }
  const [after] = await db().sql<OrderRow>`SELECT * FROM orders WHERE id = ${order.id}`;
  return supplyOf(after).state === "delivered" ? "delivered" : "trying";
}

/** What the receipt page shows. */
export function shapeSupply(o: OrderRow) {
  const s = supplyOf(o);
  if (s.kind) return { kind: s.kind, name: s.name, plan: s.plan ?? null, account: s.account ?? "", holder: s.holder, state: s.state ?? null, pins: s.pins ?? [] };
  return { name: s.name, type: s.type, holder: s.holder, state: s.state ?? null, token: s.token || null, units: s.units || null };
}
