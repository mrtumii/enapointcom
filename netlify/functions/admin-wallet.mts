import type { Config } from "@netlify/functions";
import { guardAdmin } from "../lib/auth.mts";
import { fail, json, readBody, text } from "../lib/http.mts";
import { removeReversed } from "../lib/ledger.mts";
import { approveWithdrawal, settleWithdrawal, unfreeze, walletDesk } from "../lib/wallet.mts";

const REPLIES = {
  sending: "Approved. Paystack has it.",
  refused: "Nothing was sent. Paystack refused it, or the wallet is frozen. See the note next to it.",
  unknown: "Paystack didn't answer, so it may have been sent. Look for it in Paystack before doing anything else.",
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
  if (body?.action === "remove") {
    const kobo = await removeReversed(id, text(body.reference, 40));
    return json({ ok: kobo > 0, reply: kobo ? `₦${(kobo / 100).toLocaleString("en-NG")} was taken out of the wallet. You can unfreeze it now.` : "Nothing changed. If a withdrawal of this payment is open, put that back first." });
  }
  return fail("Unknown action.");
};

export const config: Config = { path: "/api/admin/wallet", method: ["GET", "POST"] };
