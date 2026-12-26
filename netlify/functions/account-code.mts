import type { Config } from "@netlify/functions";
import { accountEmail, accountsEnabled, sendCode } from "../lib/account.mts";
import { emailReady } from "../lib/email.mts";
import { fail, json, readBody } from "../lib/http.mts";

// Emails a code to sign in with, or to delete an account with. The answer is the same whether or not
// the address has an account, so nobody can use this to find out who does.
export default async (req: Request) => {
  const body = await readBody(req);
  const purpose = body?.purpose === "delete" ? "delete" : "signin";
  // Deleting keeps working while accounts are switched off.
  if (!(purpose === "delete" ? emailReady() : accountsEnabled())) return fail("This isn't switched on right now. You can still buy without an account.", 503);
  const email = accountEmail(body?.email);
  if (!email) return fail("Please enter a valid email address.");
  const sent = await sendCode(email, purpose);
  if (sent === "wait") return fail("We've already sent codes to this address. Use the newest one, or wait before you ask again.", 409);
  if (sent === "failed") return fail("We couldn't send the email just now. Please try again in a few minutes.", 502);
  return json({ ok: true }, 201);
};

export const config: Config = {
  path: "/api/account/code",
  method: "POST",
  rateLimit: { windowSize: 60, windowLimit: 6, aggregateBy: ["ip", "domain"] },
};
