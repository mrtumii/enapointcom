import type { Config } from "@netlify/functions";
import { discoMissing, findDisco } from "../lib/disco.mts";
import { maskName } from "../lib/holder.mts";
import { fail, json, text } from "../lib/http.mts";
import { onLiveSite } from "../lib/shop.mts";
import { buy, diagnose, keyClues, lookupMeter, requery, requestId, vtpassConfigured, vtpassLive, walletBalance } from "../lib/vtpass.mts";

// VTpass's own test meter and phone numbers, from its documentation.
const TEST = { meterNumber: "1111111111111", phone: "08011111111", naira: 1000 };

/**
 * Checks the VTpass connection on a test copy of the site, without Paystack:
 *   /api/disco/selftest                      the wallet
 *   /api/disco/selftest?step=meter           VTpass's test meter
 *   /api/disco/selftest?step=buy             buys a pretend token
 *   /api/disco/selftest?step=requery&id=...  asks about that purchase again
 * Add &disco=ikeja-electric to try another company.
 * It doesn't exist on the live site and buys only in the VTpass sandbox. When the sandbox refuses
 * the keys, it asks the real account for its wallet once, only to tell whose keys they are.
 */
export default async (req: Request) => {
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

  switch (params.get("step")) {
    case "meter": {
      const holder = await lookupMeter(disco.id, TEST.meterNumber, "prepaid");
      const found = holder !== null && holder !== "unavailable";
      return reply("meter", found, found ? { name: maskName(holder.name), minNaira: holder.minNaira }
        : { reason: holder ?? "no such meter", answer: await diagnose("merchant-verify", { serviceID: disco.id, billersCode: TEST.meterNumber, type: "prepaid" }) });
    }
    case "buy": {
      const id = requestId("SELFTEST");
      const sale = await buy({ requestId: id, serviceID: disco.id, type: "prepaid", ...TEST });
      return reply("buy", sale.state === "delivered" && Boolean(sale.token), { requestId: id, sale });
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
