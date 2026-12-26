import { accountOf } from "./account.mts";
import { alreadyPaid, closeTap, type Buyer } from "./disco.mts";
import { fail, json, text } from "./http.mts";
import { walletEnabled } from "./wallet.mts";

/** Who is buying, when they are signed in, and whether the wallet pays. A guest is null and pays through Paystack. */
export async function buyerOf(req: Request, body: Record<string, unknown> | null): Promise<Buyer | null | Response> {
  const account = await accountOf(req), wallet = body?.from === "wallet";
  if (!wallet) return account ? { account: String(account.id) } : null;
  if (!walletEnabled()) return fail("Paying from the wallet isn't switched on right now. Please pay another way.", 503);
  if (!account) return fail("Please sign in again to pay from your wallet.", 401);
  const tap = text(body?.tap, 64);
  return /^[\w-]{16,64}$/.test(tap) ? { account: String(account.id), tap, payKobo: Number(body?.payKobo) } : fail("Please go back and try again.");
}

/**
 * Runs a purchase so that one tap gives one answer. After "nothing was taken" that tap can never pay, even if an earlier
 * send of it is still running. `check` only asks what became of a tap and buys nothing.
 */
export async function onlyOnce(buyer: Buyer | null, check: boolean, purchase: () => Promise<Response>): Promise<Response> {
  const before = await alreadyPaid(buyer);
  if (before) return before;
  const res = check ? fail("Nothing was taken from your wallet.", 409) : await purchase();
  if (!buyer?.tap || res.ok) return res;
  await closeTap(buyer);
  return (await alreadyPaid(buyer)) ?? json(await res.json(), 409); // always 409: the app reads 5xx as "we don't know"
}
