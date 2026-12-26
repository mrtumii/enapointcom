import type { Config, Context } from "@netlify/functions";
import { accountOf, sendCode, useCode } from "../lib/account.mts";
import { fail, json, readBody, text } from "../lib/http.mts";
import { chooseWalletRefund, openTopup, walletPage, withdrawAll } from "../lib/wallet.mts";

/*
 * GET  /api/wallet                                  balance and history
 * POST /api/wallet/topup      { amountNaira }       opens a Paystack page
 * POST /api/wallet/refund     { reference }         an undelivered order's money goes to the wallet, not the card
 * POST /api/wallet/code                             emails the code that a withdrawal needs
 * POST /api/wallet/withdraw   { code, balanceKobo } asks for the whole balance back. The owner approves it
 * All need the key from signing in. Only adding money stops when the wallet is switched off: see openTopup.
 */
export default async (req: Request, context?: Context) => {
  const action = new URL(req.url).pathname.split("/")[3] ?? "";
  if ((req.method === "GET") !== (action === "")) return fail("Not found", 404);
  const account = await accountOf(req);
  if (!account) return fail("Please sign in again.", 401);
  if (!action) return json(await walletPage(account));
  const body = await readBody(req);
  if (action === "topup") return openTopup(req, account, body?.amountNaira);
  if (action === "refund") return (await chooseWalletRefund(account, text(body?.reference, 40))) ? json({ ok: true }) : fail("This order can't be changed any more.", 409);
  if (action === "code") {
    const sent = await sendCode(account.email, "withdraw", context?.ip || "");
    if (sent === "wait") return fail("We can't send another code just yet. If you have one from us, use the newest, or try again later.", 409);
    return sent === "sent" ? json({ ok: true }, 201) : fail("We couldn't send the email just now. Please try again in a minute.", 502);
  }
  if (!(await useCode(account.email, "withdraw", body?.code))) return fail("That code isn't right, or it has expired. Check the newest email from us, or ask for a new code.", 403);
  const result = await withdrawAll(account, Number(body?.balanceKobo));
  if (result === "asked") return json({ ok: true }, 201);
  return fail(result === "frozen" ? "Your wallet is being checked, so nothing can leave it right now. Please write to us from Help."
    : result === "empty" ? "There is no money in your wallet." : "Your balance has changed since you looked, so nothing was sent. Go back and check it.", 409);
};

export const config: Config = {
  path: ["/api/wallet", "/api/wallet/topup", "/api/wallet/refund", "/api/wallet/code", "/api/wallet/withdraw"],
  method: ["GET", "POST"],
  rateLimit: { windowSize: 60, windowLimit: 30, aggregateBy: ["ip", "domain"] },
};
