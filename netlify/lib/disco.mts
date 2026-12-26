import { db, fail, json, reference } from "./http.mts";
import { receipt, sendEmail } from "./email.mts";
import type { Saving } from "./invites.mts";
import { refundToWallet, spend } from "./ledger.mts";
import { logEvent, type OrderRow } from "./payments.mts";
import { createRefund, initialize, isPaystackTestKey, listRefunds, paystackSecret, type Refund } from "./paystack.mts";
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
 *   delivered
 *   stuck    nobody knows whether it was sold. A person is told, and VTpass is still asked every half hour
 *   refund-due   VTpass confirmed that nothing was sold. The money waits for a person to approve the refund on the
 *            staff page (owner's rule, 2026-12-24). It is never bought again after this
 *   refunding / refunded   approved confirmed that nothing was sold, so the customer gets the whole payment back,
 *            the way they paid (owner's rule, 2026-12-24). It is never bought again after this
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
const SLOW_CHECK = 30 * 60_000;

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
  id: string; name: string; holder: string; state?: "queued" | "buying" | "delivered" | "stuck" | "refund-due" | "refunding" | "refunded";
  requestId?: string; refusals?: number; refusedCode?: string;
  /** What Paystack last said about the refund, or "blocked" while it won't start one. */
  refund?: string; refundTries?: number; refundTold?: boolean; checkedAt?: string; startedAt?: string; token?: string; units?: string;
  /** Electricity only. */
  type?: MeterType;
  /** Bills only: what was bought, for which number, and what VTpass is sent. */
  kind?: BillKind; account?: string; plan?: string; fields?: Record<string, unknown>; needsPin?: boolean; pins?: Pin[];
};
export const accountOf = (o: OrderRow) => o.meter_number || supplyOf(o).account || "";
export const supplyOf = (o: OrderRow) => o.metadata?.disco as Supply;

/** Moves an order from one supply state to the next. Only one caller can win each move. Money on its way to the card is no longer meant for the wallet. */
async function move(order: OrderRow, from: string, change: Partial<Supply>): Promise<OrderRow | null> {
  const [row] = await db().sql<OrderRow>`
    UPDATE orders SET metadata = jsonb_set(CASE WHEN ${change.state === "refunding"}::boolean THEN metadata - 'refundTo' ELSE metadata END, '{disco}', (metadata->'disco') || ${JSON.stringify(change)}::jsonb)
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

const WANTS_STAFF = ["blocked", "failed", "needs-attention"];
/** Whether a refund has stopped until a person does something in Paystack. */
export const refundWantsStaff = (s: Supply) => s.state === "refunding" && WANTS_STAFF.includes(s.refund ?? "");

/** Records what Paystack says about the refund, and tells the customer once, and staff when it needs them. */
async function noteRefund(order: OrderRow, refund: string, message = ""): Promise<void> {
  const s = supplyOf(order);
  if (s.refund === refund) return;
  const help = WANTS_STAFF.includes(refund);
  const row = await move(order, "refunding", { refund, checkedAt: now(), ...(help ? {} : { refundTold: true }), ...(refund === "processed" ? { state: "refunded" } : {}) });
  if (!row) return;
  await logEvent(order, "paystack", `refund-${refund}`, { message });
  const amount = `₦${(order.amount_kobo / 100).toLocaleString("en-NG")}`;
  if (help) {
    return tellStaff(row, "Refund needs a person", [
      `${amount} must go back to the customer, and Paystack ${refund === "failed" ? "couldn't send it" : refund === "blocked" ? `won't start it: "${message}"` : "needs their bank details, or only part of it was sent"}.`,
      refund === "blocked" ? "The site tries again every hour. If the balance is low, add money in Paystack." : "Open the payment in Paystack and finish it there. The order updates by itself.",
    ]);
  }
  if (s.refundTold) return;
  const m = receipt("We're sending your money back", [["Amount", amount], ["For", `${s.name}${accountOf(order) ? `, ${accountOf(order)}` : ""}`], ["Reference", order.reference]],
    ["We couldn't deliver what you paid for, so the full amount is going back to the way you paid. It can take up to 10 working days to show in your account.", "You don't need to do anything."]);
  await sendEmail(order.email, `Your money is coming back ${order.reference}`, m.html, m.text);
}

/** How far the refunds that return the whole payment together are. "needs-attention" also covers a refund of only part of it. */
const refundStatus = (order: OrderRow, refunds: Refund[]) => {
  const live = refunds.filter((r) => r.status !== "failed");
  if (!live.length && refunds.some((r) => Number(r.amount) >= order.amount_kobo)) return "failed";
  if (live.reduce((sum, r) => sum + Number(r.amount), 0) < order.amount_kobo) return "needs-attention";
  return String((live.find((r) => r.status !== "processed") ?? live[0]).status || "pending");
};

/** Returns the money of an order nothing was bought for, once a person has approved it. Paystack is always asked what it has already sent back first. */
async function giveBack(order: OrderRow): Promise<void> {
  const s = supplyOf(order), tries = s.refundTries ?? 0;
  if (!order.provider_ref) return;
  const wait = !tries ? 0 : s.refund && s.refund !== "blocked" ? SLOW_CHECK : Math.min(2 ** tries, 60) * 60_000;
  if (Date.now() - new Date(s.checkedAt ?? 0).getTime() < wait) return;
  const mine = await move(order, "refunding", { checkedAt: now(), refundTries: tries + 1 });
  if (!mine) return;
  const refunds = await listRefunds(order.provider_ref);
  if (!refunds) return;
  if (refunds.length) return noteRefund(mine, refundStatus(order, refunds));
  const [fresh] = await db().sql`SELECT 1 FROM orders WHERE id = ${order.id} AND metadata->>'disputed' IS NULL`;
  if (!fresh) return; // the bank may be taking it back already. Staff were told
  const r = await createRefund({ transactionId: order.provider_ref, reference: `${order.reference}-BACK`, amountKobo: order.amount_kobo, note: "Not delivered: the supplier sold nothing" });
  if (r.ok) return noteRefund(mine, String(r.data?.status || "pending"));
  // No answer, or "already exists": the refund may be there, so the next round asks. Anything else is a refusal.
  if (r.status >= 400 && r.status < 500 && r.status !== 409 && r.status !== 429) await noteRefund(mine, "blocked", r.message);
}

/**
 * Paystack says something happened to a refund of this order, perhaps one staff made in its dashboard.
 * Returns false when Paystack couldn't be asked, so its webhook is sent again.
 */
export async function refundChanged(order: OrderRow): Promise<boolean> {
  const s = supplyOf(order);
  if (order.status !== "paid" || !order.provider_ref || !["queued", "stuck", "refund-due", "refunding"].includes(s.state ?? "")) return true;
  const refunds = await listRefunds(order.provider_ref);
  if (!refunds) return false;
  if (!refunds.length) return true;
  const status = refundStatus(order, refunds);
  if (s.state === "refunding") await noteRefund(order, status);
  else if (!WANTS_STAFF.includes(status)) {
    // The money is already on its way back, so this order must never be bought.
    const row = await move(order, s.state!, { state: "refunding", refundTries: 1, checkedAt: now() });
    if (!row) return false;
    await noteRefund(row, status);
  }
  return true;
}

async function finish(order: OrderRow, sale: Sale): Promise<void> {
  const s = supplyOf(order), from = s.state!;
  // "Delivered" without the token or PIN the customer paid for isn't finished: it is asked about again below.
  const complete = sale.state === "delivered" && (s.kind ? !s.needsPin || sale.pins.length > 0 : Boolean(sale.token) || s.type === "postpaid");
  if (sale.state === "delivered" && complete) {
    const got = s.kind ? (s.needsPin ? { pins: sale.pins } : {}) : { token: sale.token, units: sale.units };
    const done = await move(order, from, { state: "delivered", ...got, checkedAt: now() });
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
  const waited = Date.now() - new Date(s.startedAt ?? 0).getTime();
  if (sale.state === "refused") {
    const refusals = (s.refusals ?? 0) + 1;
    // Enough tries, or the customer has waited too long already: the money goes back instead.
    const over = refusals >= MAX_REFUSALS || from === "stuck" || waited > 60 * 60_000;
    if (over) {
      // One last question before the money moves: a sold token must never be refunded as well.
      const last = await requery(s.requestId!);
      if (last.state === "delivered") return finish(order, last);
      const sure = last.state === "refused" || last.code === "015" || last.code === sale.code;
      const row = await move(order, from, { state: sure ? "refund-due" : "stuck", refusals, refusedCode: sale.code, checkedAt: now() });
      if (!row) return;
      await logEvent(order, "vtpass", sure ? "gave-up" : "stuck", { requestId: s.requestId, code: sale.code, last: last.code });
      if (from !== "stuck" || sure) {
        await tellStaff(row, sure ? "Approve a refund" : s.kind ? "Bill needs a person" : "Disco token needs a person", [
          `VTpass answered with code ${sale.code}${sale.code === "018" ? " (the VTpass wallet is low: add money)" : ""}.`,
          sure ? `Nothing was bought, so the customer is owed ₦${(order.amount_kobo / 100).toLocaleString("en-NG")}. Nothing is sent back until you approve it: open the staff console, Tokens and bills, and press "Approve refund".` : "It then gave a different answer when asked again, so no money has been sent back. Contact VTpass.",
        ]);
      }
      if (!sure) return;
      const m = receipt("We couldn't deliver your order", [["Amount", `₦${(order.amount_kobo / 100).toLocaleString("en-NG")}`], ["For", `${s.name}${accountOf(order) ? `, ${accountOf(order)}` : ""}`], ["Reference", order.reference]],
        ["The full amount is owed back to you. Our team has to approve the refund first, and we email you when they have.", "Please don't pay again for this order."]);
      return void (await sendEmail(order.email, `We couldn't deliver your order ${order.reference}`, m.html, m.text));
    }
    const row = await move(order, from, { state: "queued", refusals, checkedAt: now() });
    if (!row) return;
    await logEvent(order, "vtpass", "refused", { requestId: s.requestId, code: sale.code });
    // 019 only means the same number or meter bought something seconds ago, so staff needn't hear about the first one.
    if (refusals === 1 && sale.code !== "019") {
      await tellStaff(row, s.kind ? "Bill refused" : "Disco token refused", [
        `VTpass answered with code ${sale.code}${sale.code === "018" ? " (the VTpass wallet is low: add money)" : ""}. Nothing was bought.`,
        "The site tries again by itself, and asks you to approve a refund if it still can't buy it after about half an hour.",
      ]);
    }
    return;
  }
  // Never received, long after it was sent, or the same refusal as before: nothing was bought.
  if (sale.state === "unknown" && ((sale.code === "015" && waited > 10 * 60_000) || (s.refusedCode && sale.code === s.refusedCode))) {
    return finish(order, { state: "refused", code: sale.code });
  }
  const stuck = waited > 60 * 60_000;
  const row = await move(order, from, { state: stuck ? "stuck" : from, checkedAt: now() });
  if (row && stuck && from !== "stuck") {
    await logEvent(order, "vtpass", "stuck", { requestId: s.requestId, code: sale.state === "unknown" ? sale.code : "incomplete" });
    await tellStaff(row, s.kind ? "Bill needs a person" : "Disco token needs a person", ["VTpass hasn't confirmed this purchase after an hour. It may have been sold, so ask VTpass about the request above before buying it again or paying the customer back.", "The site keeps asking. If VTpass says it failed, we ask you to approve the refund."]);
  }
}

/** Takes a paid order one step further: buys what was paid for, or asks what became of the purchase. */
export async function supply(order: OrderRow): Promise<void> {
  const s = supplyOf(order);
  if (!isSupplied(order) || order.status !== "paid" || !paystackSecret()) return;
  // An order paid for with test money must never get a real token, even if live keys are added later.
  if (Boolean(order.metadata?.live) === isPaystackTestKey()) return;
  // A refund doesn't need the supplier.
  if (s.state === "refunding") return giveBack(order);
  if (!supplierReady()) return;
  if (s.state === "buying" || s.state === "stuck") {
    if (Date.now() - new Date(s.checkedAt ?? 0).getTime() < (s.state === "stuck" ? SLOW_CHECK : 10_000)) return;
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

/** Who is signed in. `tap` is there when they pay from the wallet: the same tap sent twice is one payment. */
export type Buyer = { account: string; tap?: string; payKobo?: number };
/** The order an earlier send of the same tap made. */
export async function tapped(buyer: Buyer | null): Promise<OrderRow | null> {
  if (!buyer?.tap) return null;
  const [row] = await db().sql<OrderRow>`SELECT * FROM orders WHERE metadata->>'tap' = ${`${buyer.account}/${buyer.tap}`}::text`;
  return row ?? null;
}
/** Makes sure a tap that hasn't paid never will, so "nothing was taken" stays true for an earlier send that is still running. */
export async function closeTap(buyer: Buyer): Promise<void> {
  const tap = `${buyer.account}/${buyer.tap}`;
  await db().sql`
    INSERT INTO orders (reference, purpose, amount_kobo, provider, status, metadata)
    VALUES (${reference("TAP", 10)}, 'wallet-refused', 0, 'wallet', 'failed', ${JSON.stringify({ tap })}::jsonb) ON CONFLICT DO NOTHING`;
  await db().sql`UPDATE orders SET status = 'failed' WHERE metadata->>'tap' = ${tap}::text AND status = 'pending'`;
}
const paidFromWallet = (order: OrderRow) => json({ reference: order.reference, paid: true, at: order.created_at }, 201);
/** The whole answer when this tap already paid, so a lost connection can't make somebody pay twice. */
export const alreadyPaid = async (buyer: Buyer | null) => { const o = await tapped(buyer); return o?.status === "paid" ? paidFromWallet(o) : null; };

/** Records an order for something VTpass supplies and opens its Paystack page. Everything must have been checked first. */
export async function openSupplied(req: Request, o: { purpose: "disco-token" | "bill"; email: string; phone: string; meterNumber: string; kobo: number; feeKobo: number; supply: Supply; productName?: string; saving?: Saving | null; buyer?: Buyer | null }): Promise<Response> {
  const sql = db().sql;
  const ref = reference("ENA", 10), feeKobo = o.feeKobo - (o.saving?.kobo ?? 0); // a discount comes off ENA's fee, so the supplier is paid the same
  if (o.buyer?.tap && o.buyer.payKobo !== o.kobo + feeKobo) return fail("The price has changed since you looked. Nothing was taken from your wallet. Go back and check it again.", 409);
  const [inserted] = await sql<OrderRow>`
    INSERT INTO orders (reference, email, phone, meter_number, purpose, amount_kobo, service_charge_kobo, units_kwh_milli, provider, metadata)
    VALUES (${ref}, ${o.email}, ${o.phone}, ${o.meterNumber}, ${o.purpose}, ${o.kobo + feeKobo}, ${feeKobo}, 0, ${o.buyer?.tap ? "wallet" : "paystack"},
            ${JSON.stringify({ disco: o.supply, live: vtpassLive(), productName: o.productName, saving: o.saving ?? undefined, buyer: o.buyer?.account, tap: o.buyer?.tap ? `${o.buyer.account}/${o.buyer.tap}` : undefined })}::jsonb)
    ON CONFLICT DO NOTHING RETURNING *`;
  if (o.buyer?.tap) return payFromWallet(inserted ?? (await tapped(o.buyer))!, o.kobo + feeKobo, o.meterNumber || o.supply.account || "", o.buyer);
  const order = inserted!;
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

async function payFromWallet(order: OrderRow, kobo: number, number: string, buyer: Buyer): Promise<Response> {
  const again = "Nothing was taken from your wallet. Please go back and check the price again.";
  if (order.amount_kobo !== kobo || !supplyOf(order) || accountOf(order) !== number) return fail(again, 409);
  const paid = await spend(order, buyer.account);
  if (paid === "short") return fail("Your wallet can't pay for this right now. Nothing was taken. Add money, or pay another way.", 409);
  if (paid === "already") return (await alreadyPaid(buyer)) ?? fail(again, 409);
  await logEvent(paid, "wallet", "settled", { amountKobo: kobo });
  await supply(paid).catch((e) => console.error("[disco] supply:", e instanceof Error ? e.message : e));
  return paidFromWallet(order);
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

/** Works through paid orders still waiting for what they bought, or for their money back. */
export async function supplyWaiting(): Promise<number> {
  if (!paystackSecret()) return 0;
  const slow = new Date(Date.now() - SLOW_CHECK).toISOString();
  const orders = await db().sql<OrderRow>`
    SELECT * FROM orders WHERE purpose IN ('disco-token', 'bill') AND status = 'paid'
      AND (metadata->'disco'->>'state' IN ('queued', 'buying')
        OR (metadata->'disco'->>'state' = 'refunding' AND COALESCE(metadata->'disco'->>'refund', 'blocked') = 'blocked')
        OR (metadata->'disco'->>'state' IN ('stuck', 'refunding') AND COALESCE(metadata->'disco'->>'checkedAt', '') < ${slow}))
    ORDER BY random() LIMIT 20`;
  await Promise.allSettled(orders.map(supply));
  return orders.length;
}

/**
 * Staff's "Check and try again" on an order that needs a person. VTpass is always asked about the last purchase
 * first, and a new one is sent only when it says that one sold nothing, so this can't buy a token twice.
 */
export async function recheck(order: OrderRow): Promise<"delivered" | "trying" | "unknown" | "refused" | "refunding" | "refund-due"> {
  const s = supplyOf(order);
  if (order.status !== "paid" || !supplierReady() || Boolean(order.metadata?.live) !== vtpassLive()) return "refused";
  if (s.state === "delivered") return "delivered";
  if (s.state === "refund-due") return "refund-due";
  if (s.state === "refunding" || s.state === "refunded") return "refunding";
  if (s.state !== "stuck") return "trying";
  const last = await requery(s.requestId!);
  if (last.state === "unknown" && last.code !== "015" && last.code !== s.refusedCode) return "unknown";
  const open = await move(order, "stuck", { state: "buying", checkedAt: now() });
  if (!open) return "trying";
  await logEvent(order, "console", "disco-recheck", { requestId: s.requestId, answer: last.state });
  if (last.state === "delivered") await finish(open, last);
  else {
    const again = await move(open, "buying", { state: "queued", refusals: 0 });
    if (again) await supply(again);
  }
  const [after] = await db().sql<OrderRow>`SELECT * FROM orders WHERE id = ${order.id}`;
  const state = supplyOf(after).state;
  return state === "delivered" ? "delivered" : state === "refunding" || state === "refunded" ? "refunding" : "trying";
}

/** Paid from the wallet, or the customer asked for it there. */
export const backToWallet = (o: OrderRow) => o.provider === "wallet" || o.metadata?.refundTo === "wallet";

/** Staff's "Approve refund". This is the only way the site sends a customer's money back. */
export async function approveRefund(order: OrderRow): Promise<"delivered" | "refunding" | "refund-due" | "refused" | "disputed" | "later" | "partly"> {
  const s = supplyOf(order);
  if (s.state === "delivered") return "delivered";
  if (s.state === "refunding" || s.state === "refunded") return "refunding";
  if (s.state !== "refund-due" || order.status !== "paid" || (!order.provider_ref && !backToWallet(order)) || !paystackSecret() || Boolean(order.metadata?.live) === isPaystackTestKey()) return "refused";
  if (order.metadata?.disputed) return "disputed"; // the bank may already be taking the money back
  // It may have waited for days, so ask once more whether it was sold after all.
  const last = supplierReady() ? await requery(s.requestId!) : null;
  if (last?.state === "delivered") await finish(order, last);
  else if (backToWallet(order)) {
    // The card may have been paid back by hand. Then the wallet must not get it too.
    const refunds = order.provider === "wallet" ? [] : await listRefunds(order.provider_ref!);
    if (!refunds) return "later";
    if (refunds.some((r) => r.status !== "failed")) {
      if (!(await refundChanged(order))) return "later";
      const [now] = await db().sql<OrderRow>`SELECT * FROM orders WHERE id = ${order.id}`;
      return supplyOf(now).state === "refund-due" ? "partly" : "refunding";
    }
    if (await refundToWallet(order)) {
      await logEvent(order, "console", "refund-approved", { amountKobo: order.amount_kobo, to: "wallet" });
      const m = receipt("Your money is back in your wallet", [["Amount", `₦${(order.amount_kobo / 100).toLocaleString("en-NG")}`], ["For", s.name], ["Reference", order.reference]], ["We couldn't deliver what you paid for, so the full amount is in your wallet. You can spend it now, or send it back to yourself."]);
      await sendEmail(order.email, `Your money is back in your wallet ${order.reference}`, m.html, m.text);
    }
  } else {
    const row = await move(order, "refund-due", { state: "refunding", checkedAt: now() });
    if (row) {
      await logEvent(order, "console", "refund-approved", { amountKobo: order.amount_kobo });
      await giveBack(row);
    }
  }
  const [after] = await db().sql<OrderRow>`SELECT * FROM orders WHERE id = ${order.id}`;
  const state = supplyOf(after).state;
  if (after.metadata?.disputed && state !== "delivered") return "disputed";
  return state === "delivered" ? "delivered" : state === "refunding" || state === "refunded" ? "refunding" : state === "refund-due" ? "refund-due" : "refused";
}

/** The customer's bank has opened a dispute on this payment. Staff are told once, and the site won't send the money back as well. */
export async function disputed(order: OrderRow): Promise<void> {
  const [row] = await db().sql<OrderRow>`UPDATE orders SET metadata = metadata || '{"disputed":true}'::jsonb WHERE id = ${order.id} AND metadata->>'disputed' IS NULL RETURNING *`;
  if (row) await tellStaff(row, "A payment is disputed", ["Answer it in Paystack. The site won't refund this order while the bank may already be taking the money back. If a refund is still owed, send it in Paystack; the order updates by itself."]);
}

/** What the receipt page shows. */
export function shapeSupply(o: OrderRow) {
  const s = supplyOf(o), wallet = backToWallet(o) ? { wallet: true } : {};
  if (s.kind) return { ...wallet, kind: s.kind, name: s.name, plan: s.plan ?? null, account: s.account ?? "", holder: s.holder, state: s.state ?? null, pins: s.pins ?? [] };
  return { ...wallet, name: s.name, type: s.type, holder: s.holder, state: s.state ?? null, token: s.token || null, units: s.units || null };
}
