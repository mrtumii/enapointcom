import type { Config, Context } from "@netlify/functions";
import { accountEmail, accountsEnabled, sendCode } from "../lib/account.mts";
import { emailReady } from "../lib/email.mts";
import { fail, json, readBody } from "../lib/http.mts";

// Emails a code to sign in with, or to delete an account with. The answer is the same whether or not
// the address has an account, so nobody can use this to find out who does.
export default async (req: Request, context?: Context) => {
  // A page on another website can only send plain text without asking us first, so this stops it from using its visitors.
  if (!/^application\/json\b/i.test(req.headers.get("content-type") || "")) return fail("Please try again from enapoint.com or the app.", 415);
  const body = await readBody(req);
  const purpose = body?.purpose === "delete" ? "delete" : "signin";
  // Deleting keeps working while accounts are switched off.
  if (!(purpose === "delete" ? emailReady() : accountsEnabled())) return fail("This isn't switched on right now. You can still buy without an account.", 503);
  const email = accountEmail(body?.email);
  if (!email) return fail("Please enter a valid email address.");
  const sent = await sendCode(email, purpose, context?.ip || "", context?.waitUntil && ((work) => context.waitUntil(work)));
  if (sent === "wait") return fail("We can't send another code just yet. If you have one from us, use the newest, or try again later.", 409);
  if (sent === "failed") return fail("We couldn't send the email just now. Please try again in a minute.", 502);
  return json({ ok: true }, 201);
};

export const config: Config = {
  path: "/api/account/code",
  method: "POST",
  rateLimit: { windowSize: 60, windowLimit: 6, aggregateBy: ["ip", "domain"] },
};
