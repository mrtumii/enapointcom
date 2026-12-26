/*
 * Transactional email through Resend (RESEND_API_KEY). Sending never throws: a
 * missing or rejected key is logged and the caller carries on, because a receipt
 * must never stop a paid order from being recorded.
 *   RESEND_FROM      sender, default "ENA Plus <receipts@enapoint.com>" (the domain must be verified in Resend)
 *   RESEND_REPLY_TO  reply-to address, default sales@enapoint.com
 */

const env = (name: string, fallback = "") => (process.env[name] || "").trim() || fallback;

/** Whether a real Resend key is set. The live site once held a placeholder word here, and a code that is never sent locks people out. */
export const emailReady = () => env("RESEND_API_KEY").startsWith("re_");

export const escapeHtml = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export async function sendEmail(to: string, subject: string, html: string, text: string): Promise<boolean> {
  const key = env("RESEND_API_KEY");
  if (!key || !to) {
    console.warn("[email] not sent: RESEND_API_KEY or recipient missing");
    return false;
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: env("RESEND_FROM", "ENA Plus <receipts@enapoint.com>"),
        reply_to: env("RESEND_REPLY_TO", "sales@enapoint.com"),
        to: [to], subject, html, text,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      console.error("[email] Resend rejected the receipt:", res.status, (body as any)?.name ?? "", (body as any)?.message ?? "");
      return false;
    }
    return true;
  } catch (e) {
    console.error("[email] Resend unreachable:", e instanceof Error ? e.message : e);
    return false;
  }
}

/** A plain receipt: a title, rows of label/value pairs and closing notes. */
export function receipt(title: string, rows: [string, string][], notes: string[]) {
  const html = `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;color:#16181b;max-width:560px;margin:0 auto;padding:24px">
<p style="font-weight:700;font-size:18px">ENA <span style="color:#f26b1d">Plus</span></p>
<h1 style="font-size:22px">${escapeHtml(title)}</h1>
<table style="width:100%;border-collapse:collapse;margin:16px 0">${rows
    .map(([k, v]) => `<tr><td style="padding:8px 0;border-bottom:1px solid #e5e5e5;color:#5c636b">${escapeHtml(k)}</td><td style="padding:8px 0;border-bottom:1px solid #e5e5e5;text-align:right">${escapeHtml(v)}</td></tr>`)
    .join("")}</table>
${notes.map((n) => `<p style="font-size:14px;line-height:1.5">${escapeHtml(n)}</p>`).join("")}
<p style="font-size:13px;color:#5c636b">Enapoint Nigeria · No. 641 Samuel Jereton Mariere Rd, Apo–Gudu, Abuja · +234 817 918 9600 · sales@enapoint.com</p>
</body></html>`;
  const text = [title, "", ...rows.map(([k, v]) => `${k}: ${v}`), "", ...notes, "", "Enapoint Nigeria, Abuja · +234 817 918 9600 · sales@enapoint.com"].join("\n");
  return { html, text };
}
