import type { Config } from "@netlify/functions";
import { guardAdmin } from "../lib/auth.mts";
import { fail, json, readBody, text } from "../lib/http.mts";
import { approveWithdrawal, disputeWon, settleWithdrawal, takeOut, unfreeze, walletDesk } from "../lib/wallet.mts";

const REPLIES = {
  sending: "Approved. Paystack has it.",
  refused: "Nothing was sent. Paystack refused it, or the wallet is frozen. See the note next to it.",
  unknown: "Paystack didn't answer, so it may have been sent. Look for it in Paystack before doing anything else.",
  disputed: "The customer's bank has a dispute on this payment, so nothing was sent. Put the withdrawal back, then settle the dispute under Frozen wallets.",
  gone: "Somebody already decided on this one.",
};

// The console's "Wallet withdrawals": the only place where money leaves a wallet for a card or bank account.
export default async (req: Request) => {
  const denied = guardAdmin(req);
  if (denied) return denied;
  if (req.method === "GET") return json(await walletDesk());
  const body = await readBody(req), id = text(body?.id, 20);
  if (body?.action === "approve") { const r = await approveWithdrawal(id); return json({ ok: r === "sending", reply: REPLIES[r] }); }
  if (body?.action === "return" || body?.action === "sent") {
    const ok = await settleWithdrawal(id, body.action === "sent");
    return json({ ok, reply: !ok ? "Nothing changed. Paystack may already have it, or didn't answer. If its answer was lost, wait an hour before putting the money back." : body.action === "sent" ? "Marked as sent." : "The money is back in the customer's wallet." });
  }
  if (body?.action === "unfreeze") return json((await unfreeze(id)) ? { ok: true, reply: "The wallet works again." } : { ok: false, reply: "Nothing changed." });
  if (body?.action === "remove") return json(await takeOut(id, text(body.reference, 40)));
  if (body?.action === "won") return json((await disputeWon(id, text(body.reference, 40))) ? { ok: true, reply: "The payment stays in the wallet. You can unfreeze it once nothing else is listed under it." } : { ok: false, reply: "Nothing changed." });
  return fail("Unknown action.");
};

export const config: Config = { path: "/api/admin/wallet", method: ["GET", "POST"] };
