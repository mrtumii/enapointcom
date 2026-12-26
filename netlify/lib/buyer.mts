import { accountOf } from "./account.mts";
import type { Buyer } from "./disco.mts";
import { fail, text } from "./http.mts";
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
