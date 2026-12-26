import type { Config } from "@netlify/functions";
import { accountEmail, accountOf, accountsEnabled, cleanSaved, closeOthers, closeSession, deleteAccount, openSession, ordersFor, saveTo, useCode } from "../lib/account.mts";
import { fail, json, readBody } from "../lib/http.mts";
import { walletOf } from "../lib/ledger.mts";
import { walletHolds } from "../lib/wallet.mts";

const WRONG = "That code isn't right, or it has expired. Check the newest email from us, or ask for a new code.";

/*
 * POST /api/account/signin   { email, code }   signs a phone in
 * POST /api/account/delete   { email, code }   deletes the account (needs its own code, also when signed in)
 * GET  /api/account                            saved meters and paid orders
 * POST /api/account/saved    { version, meters, places, hidden }   409 when another phone saved since that version
 * POST /api/account/signout
 * POST /api/account/others                     signs out every other phone
 * The last four need the key from signing in: "Authorization: Bearer ena_app_…". It is never a cookie,
 * so another website can't use it.
 */
export default async (req: Request) => {
  const action = new URL(req.url).pathname.split("/")[3] ?? "";
  if ((req.method === "GET") !== (action === "")) return fail("Not found", 404);
  if (action === "delete") {
    const body = await readBody(req), email = accountEmail(body?.email);
    if (!email || !(await useCode(email, "delete", body?.code))) return fail(WRONG, 403);
    const holds = await walletHolds(email); // told only to someone who has the code
    if (holds) return fail(holds, 422);
    await deleteAccount(email);
    return json({ ok: true });
  }
  if (action === "signout") { await closeSession(req); return json({ ok: true }); }
  if (!accountsEnabled()) return fail("Accounts aren't switched on right now. You can still buy without one.", 503);
  if (action === "signin") {
    const body = await readBody(req), email = accountEmail(body?.email);
    if (!email || !(await useCode(email, "signin", body?.code))) return fail(WRONG, 403);
    return json({ email, key: await openSession(email) }, 201);
  }
  const account = await accountOf(req);
  if (!account) return fail("Please sign in again.", 401);
  if (action === "saved") {
    const body = await readBody(req);
    if (!body) return fail("Nothing to save.");
    const saved = cleanSaved(body);
    return (await saveTo(account, body.version, saved)) ? json({ saved }) : fail("Another phone saved first.", 409);
  }
  if (action === "others") { await closeOthers(req, account); return json({ ok: true }); }
  return json({ id: String(account.id), email: account.email, version: account.version, saved: cleanSaved(account.saved), orders: await ordersFor(account), wallet: await walletOf(account.id) });
};

export const config: Config = {
  path: ["/api/account", "/api/account/signin", "/api/account/delete", "/api/account/saved", "/api/account/signout", "/api/account/others"],
  method: ["GET", "POST"],
  rateLimit: { windowSize: 60, windowLimit: 40, aggregateBy: ["ip", "domain"] },
};
