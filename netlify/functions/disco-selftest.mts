import type { Config } from "@netlify/functions";
import { discoMissing, findDisco } from "../lib/disco.mts";
import { maskName } from "../lib/holder.mts";
import { fail, json } from "../lib/http.mts";
import { onLiveSite } from "../lib/shop.mts";
import { buy, diagnose, keyClues, lookupMeter, requery, requestId, vtpassConfigured, vtpassLive, walletBalance } from "../lib/vtpass.mts";

// VTpass's own test meter and phone numbers, from its documentation.
const TEST = { meterNumber: "1111111111111", phone: "08011111111", naira: 1000 };

/**
 * Checks the VTpass connection on a test copy of the site, without Paystack: reads the
 * wallet, looks up VTpass's test meter, buys a pretend token and asks about it again.
 * Open /api/disco/selftest?disco=ikeja-electric to try another company.
 * It doesn't exist on the live site and buys only in the VTpass sandbox. When the sandbox refuses
 * the keys, it asks the real account for its wallet once, only to tell whose keys they are.
 */
export default async (req: Request) => {
  if (onLiveSite() || vtpassLive()) return fail("Not found.", 404);
  if (!vtpassConfigured()) return json({ ok: false, missing: discoMissing() }, 503);
  const disco = findDisco(new URL(req.url).searchParams.get("disco") || "abuja-electric");
  if (!disco) return fail("Unknown company.", 404);

  const [wallet, holder] = await Promise.all([walletBalance(), lookupMeter(disco.id, TEST.meterNumber, "prepaid")]);
  const id = requestId("SELFTEST");
  const bought = await buy({ requestId: id, serviceID: disco.id, type: "prepaid", ...TEST });
  const asked = await requery(id);
  const delivered = bought.state === "delivered" && Boolean(bought.token);
  return json({
    ok: wallet !== null && Boolean(holder) && holder !== "unavailable" && delivered && asked.state === "delivered",
    company: disco.name,
    wallet,
    meter: holder && holder !== "unavailable" ? { found: true, name: maskName(holder.name), minNaira: holder.minNaira } : { found: false, reason: holder ?? "no such meter" },
    purchase: bought,
    askedAgain: asked,
    ...(wallet === null ? { walletAnswer: await diagnose("balance"), // api-key + public-key
      meterAnswer: await diagnose("merchant-verify", { serviceID: disco.id, billersCode: TEST.meterNumber, type: "prepaid" }), // api-key + secret-key
      keys: await keyClues() } : {}),
    missing: discoMissing(),
  });
};

export const config: Config = {
  path: "/api/disco/selftest",
  method: "GET",
  rateLimit: { windowSize: 60, windowLimit: 15, aggregateBy: ["domain"] },
};
