import type { Config, Context } from "@netlify/functions";
import { discoMissing, findDisco } from "../lib/disco.mts";
import { maskName } from "../lib/holder.mts";
import { payFields, SERVICES, titleOf } from "../lib/bills.mts";
import { fail, json, text } from "../lib/http.mts";
import { onLiveSite } from "../lib/shop.mts";
import { buy, diagnose, identify, keyClues, listPlans, lookupMeter, pay, requery, requestId, vtpassConfigured, vtpassLive, walletBalance } from "../lib/vtpass.mts";

// VTpass's own test meter and phone numbers, from its documentation. ₦5,000 is the highest minimum any company sets.
const TEST = { meterNumber: "1111111111111", phone: "08011111111", naira: 5000 };

/**
 * Checks the VTpass connection on a test copy of the site, without Paystack:
 *   /api/disco/selftest                      the wallet
 *   /api/disco/selftest?step=meter           VTpass's test meter
 *   /api/disco/selftest?step=buy             buys a pretend token
 *   /api/disco/selftest?step=requery&id=...  asks about that purchase again
 *   /api/disco/selftest?step=plans&service=mtn-data   how many plans VTpass lists, and the first few
 *   /api/disco/selftest?step=find&service=dstv        VTpass's test decoder or JAMB profile
 *   /api/disco/selftest?step=bill&service=mtn-data    buys the cheapest plan, or ₦100 of airtime (add &renew=1 for DStv and GOtv)
 * Add &disco=ikeja-electric to try another company, and &naira=2000 for another amount. A purchase that takes over 7 seconds answers
 * "still waiting" with its requestId; the result goes to the function log, or ask with step=requery.
 * It doesn't exist on the live site and buys only in the VTpass sandbox. When the sandbox refuses
 * the keys, it asks the real account for its wallet once, only to tell whose keys they are.
 */
export default async (req: Request, context?: Context) => {
  if (onLiveSite() || vtpassLive()) return fail("Not found.", 404);
  if (!vtpassConfigured()) return json({ ok: false, missing: discoMissing() }, 503);
  const params = new URL(req.url).searchParams;
  const disco = findDisco(params.get("disco") || "abuja-electric");
  if (!disco) return fail("Unknown company.", 404);

  // One step per request, each with its time, because VTpass can be slow.
  const started = Date.now();
  const reply = (step: string, ok: boolean, result: Record<string, unknown>) => {
    const answer = { step, ok, company: disco.name, seconds: (Date.now() - started) / 1000, ...result, missing: discoMissing() };
    // Also logged, for when the browser stops waiting first. It's sandbox data, and never has a key in it.
    console.log("[disco-selftest]", JSON.stringify(answer));
    return json(answer);
  };

  // Answers before the visitor's browser gives up, because a repeated visit would buy twice.
  const soon = async (step: string, id: string, purchase: Promise<Response>) => {
    context?.waitUntil?.(purchase);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<Response>((done) => {
      timer = setTimeout(() => done(json({ step, ok: null, waiting: true, requestId: id, company: disco.name })), 7000);
    });
    return Promise.race([purchase, late]).finally(() => clearTimeout(timer));
  };

  const service = SERVICES.find((s) => s.id === params.get("service")) ?? SERVICES[0];
  const account = service.account === "none" ? "" : service.account === "jamb" ? "0123456789" : service.account === "card" || service.id === "spectranet" ? "1212121212" : TEST.phone;
  const about = { company: titleOf(service) };

  switch (params.get("step")) {
    case "plans": {
      const plans = await listPlans(service.id);
      return reply("plans", Boolean(plans?.length), { ...about, count: plans?.length ?? null, first: plans?.slice(0, 5), ...(plans?.length ? {} : { answer: await diagnose(`service-variations?serviceID=${service.id}`) }) });
    }
    case "find": {
      const plan = service.account === "jamb" ? (await listPlans(service.id))?.[0] : null;
      const c = await identify({ serviceID: service.id, billersCode: account, ...(plan ? { type: plan.code } : {}) });
      return reply("find", Boolean(c) && c !== "unavailable", { ...about, found: c });
    }
    case "bill": {
      const renew = params.get("renew") === "1";
      const id = requestId("SELFTEST");
      const purchase = async () => {
        const plan = service.kind === "airtime" || renew ? null : (await listPlans(service.id))?.[0] ?? null;
        if (service.kind !== "airtime" && !renew && !plan) return reply("bill", false, { ...about, reason: "no plans" });
        const sale = await pay(id, payFields(service, { account, phone: TEST.phone, plan, kobo: plan?.kobo ?? (renew ? 185000 : 10000), renew }));
        return reply("bill", sale.state === "delivered" && (!service.pin || sale.pins.length > 0), { ...about, requestId: id, plan, sale });
      };
      return soon("bill", id, purchase());
    }
    case "meter": {
      const holder = await lookupMeter(disco.id, TEST.meterNumber, "prepaid");
      const found = holder !== null && holder !== "unavailable";
      return reply("meter", found, found ? { name: maskName(holder.name), minNaira: holder.minNaira }
        : { reason: holder ?? "no such meter", answer: await diagnose("merchant-verify", { serviceID: disco.id, billersCode: TEST.meterNumber, type: "prepaid" }) });
    }
    case "buy": {
      const id = requestId("SELFTEST");
      return soon("buy", id, buy({ requestId: id, serviceID: disco.id, type: "prepaid", ...TEST, naira: Math.min(Number(params.get("naira")) || TEST.naira, 20_000) })
        .then((sale) => reply("buy", sale.state === "delivered" && Boolean(sale.token), { requestId: id, sale })));
    }
    case "requery": {
      const sale = await requery(text(params.get("id"), 60));
      return reply("requery", sale.state === "delivered" && Boolean(sale.token), { sale });
    }
    default: {
      const balance = await walletBalance();
      return reply("wallet", balance !== null, balance !== null ? { balance } : { answer: await diagnose("balance"), keys: await keyClues() });
    }
  }
};

export const config: Config = {
  path: "/api/disco/selftest",
  method: "GET",
  rateLimit: { windowSize: 60, windowLimit: 15, aggregateBy: ["domain"] },
};
