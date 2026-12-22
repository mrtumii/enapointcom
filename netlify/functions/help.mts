import type { Config } from "@netlify/functions";
import { createHash } from "node:crypto";
import { db, fail, json, readBody, text } from "../lib/http.mts";
import { receipt, sendEmail } from "../lib/email.mts";
import type { OrderRow } from "../lib/payments.mts";

const SUPPORT_EMAIL = "info@enapoint.com";

/** The same question about the same order always gets the same case, so a double tap can't open two. */
function caseNumber(reference: string, message: string) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = createHash("sha256").update(`${reference}\n${message}`).digest();
  return "HELP-" + Array.from(bytes.subarray(0, 7), (b) => alphabet[b % alphabet.length]).join("");
}

// "Get help" on a receipt. The customer only writes what's wrong: who they are and what
// they bought come from the order. The case lands in the console's messages with its number.
// Nothing personal is returned, because anyone holding the receipt link can call this.
export default async (req: Request) => {
  const body = await readBody(req);
  const reference = text(body?.reference, 40);
  const message = text(body?.message, 2000);
  if (message.length < 5) return fail("Please tell us what went wrong.");

  const sql = db().sql;
  const [order] = reference ? await sql<OrderRow>`SELECT * FROM orders WHERE reference = ${reference} LIMIT 1` : [];
  if (!order) return fail("We couldn't find that order. Please email info@enapoint.com with your receipt.", 404);

  const id = caseNumber(order.reference, message);
  const reply = "We reply by email within one working day.";
  const title = `[${id}] ${order.reference}`;
  const name = order.metadata?.customer?.name || order.email || order.reference;
  const about = `Order ${order.reference}, ${order.status}, ${order.meter_number ? `meter ${order.meter_number}` : order.metadata?.productName || "shop order"}`;
  const [saved] = await sql<{ id: number }>`
    INSERT INTO contact_messages (topic, name, company, email, phone, message)
    SELECT 'support', ${name}, ${title}, ${order.email}, ${order.phone}, ${`${about}\n\n${message}`}
    WHERE NOT EXISTS (SELECT 1 FROM contact_messages WHERE company = ${title})
    RETURNING id`;
  if (!saved) return json({ ok: true, caseNumber: id, reply });

  const rows: [string, string][] = [["Case", id], ["Order", order.reference], ["Your message", message]];
  const customer = receipt("We have your message", rows, [reply, "Keep the case number. You don't need to pay again or send this twice."]);
  const staff = receipt("New help request", [...rows, ["About", about], ["Customer", [name, order.email, order.phone].filter(Boolean).join(", ")]], ["Reply to the customer within one working day."]);
  await Promise.all([
    sendEmail(SUPPORT_EMAIL, `Help request ${id}`, staff.html, staff.text),
    order.email ? sendEmail(order.email, `We have your message (${id})`, customer.html, customer.text) : null,
  ]);
  return json({ ok: true, caseNumber: id, reply }, 201);
};

export const config: Config = {
  path: "/api/help",
  method: "POST",
  rateLimit: { windowSize: 60, windowLimit: 6, aggregateBy: ["ip", "domain"] },
};
