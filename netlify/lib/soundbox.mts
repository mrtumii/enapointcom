import mqtt from "mqtt";
import { db } from "./http.mts";

/*
 * "Payment received" announcements for the Pi soundbox.
 *
 * The Pi runs the ena-edge agent (services/ena-meter-backend/edge), which already
 * holds an MQTT session with mqtt.enapoint.com and subscribes to its own command
 * topic, ena/v1/<gatewaySn>/cmd. An announcement is one more command on that topic:
 *
 *   { "id": "pay-123", "gatewaySn": "ENA-GW-APO-001", "meterSn": "", "method": "ANNOUNCE",
 *     "value": { "text": "Payment received. 5,000 naira for meter 4512889023.",
 *                "kind": "meter-topup", "amount": 5000, "currency": "NGN",
 *                "amountMinor": 500000, "meter": "4512889023", "product": null, "reference": "ENA-…" } }
 *
 * Every paid order is queued in soundbox_announcements first and then published, so
 * a broker that is briefly unreachable doesn't lose the message: the soundbox-retry
 * scheduled function publishes anything still pending.
 *
 * Settings (nothing is sent until the first three are set):
 *   ENA_SOUNDBOX_GATEWAYS       gateway serial(s) of the soundbox Pi, comma separated
 *   ENA_SOUNDBOX_MQTT_URL       e.g. mqtts://mqtt.enapoint.com:8883
 *   ENA_SOUNDBOX_MQTT_USERNAME  the broker's notifier login (NOTIFIER_MQTT_USERNAME on the broker)
 *   ENA_SOUNDBOX_MQTT_PASSWORD  its password (NOTIFIER_MQTT_PASSWORD on the broker)
 */

const env = (name: string) => (process.env[name] || "").trim();
export const gateways = () => env("ENA_SOUNDBOX_GATEWAYS").split(",").map((s) => s.trim()).filter((s) => /^[A-Za-z0-9_.-]{1,64}$/.test(s));
const configured = () => Boolean(gateways().length && env("ENA_SOUNDBOX_MQTT_URL") && env("ENA_SOUNDBOX_MQTT_USERNAME"));

export type Announcement = {
  text: string; kind: "meter-topup" | "disco-token" | "bill" | "shop"; amount: number; currency: string; amountMinor: number;
  meter: string | null; product: string | null; quantity: number | null; reference: string;
};

type Row = { id: number; order_id: number | null; gateway_sn: string; payload: Announcement };

/** Spoken form of an amount: "5,000 naira", "801 US dollars". */
export function spokenAmount(amountMinor: number, currency: string) {
  const major = amountMinor / 100;
  const n = major.toLocaleString("en-US", { maximumFractionDigits: major % 1 ? 2 : 0 });
  return currency === "NGN" ? `${n} naira` : currency === "USD" ? `${n} US dollars` : `${n} ${currency}`;
}

function publishAll(rows: Row[]): Promise<{ sent: number[]; failed: { id: number; error: string }[] }> {
  return new Promise((resolve) => {
    const sent: number[] = [];
    const failed: { id: number; error: string }[] = [];
    const client = mqtt.connect(env("ENA_SOUNDBOX_MQTT_URL"), {
      username: env("ENA_SOUNDBOX_MQTT_USERNAME"),
      password: env("ENA_SOUNDBOX_MQTT_PASSWORD") || undefined,
      clientId: `ena-netlify-notify-${crypto.randomUUID().slice(0, 8)}`,
      clean: true,
      reconnectPeriod: 0,
      connectTimeout: 6_000,
    });
    let done = false;
    const finish = (error?: string) => {
      if (done) return;
      done = true;
      clearTimeout(hard);
      if (error) for (const r of rows) if (!sent.includes(r.id)) failed.push({ id: r.id, error });
      client.end(true, {}, () => resolve({ sent, failed }));
    };
    const hard = setTimeout(() => finish("timed out"), 10_000);
    client.on("error", (e) => finish(e.message));
    client.on("connect", async () => {
      for (const r of rows) {
        const body = { id: `pay-${r.id}`, gatewaySn: r.gateway_sn, meterSn: "", method: "ANNOUNCE", value: r.payload };
        await new Promise<void>((ok) =>
          client.publish(`ena/v1/${r.gateway_sn}/cmd`, JSON.stringify(body), { qos: 1 }, (err) => {
            if (err) failed.push({ id: r.id, error: err.message });
            else sent.push(r.id);
            ok();
          }),
        );
      }
      finish();
    });
  });
}

/** Publishes queued rows and records the outcome of each. */
export async function flush(rows: Row[]) {
  if (!rows.length || !configured()) return { sent: 0, failed: 0 };
  const sql = db().sql;
  const { sent, failed } = await publishAll(rows);
  for (const id of sent) await sql`UPDATE soundbox_announcements SET status = 'sent', sent_at = now(), attempts = attempts + 1 WHERE id = ${id}`;
  for (const f of failed) {
    await sql`UPDATE soundbox_announcements SET attempts = attempts + 1, last_error = ${f.error.slice(0, 300)},
      status = CASE WHEN attempts + 1 >= 10 THEN 'failed' ELSE 'pending' END WHERE id = ${f.id}`;
  }
  if (failed.length) console.error(`[soundbox] ${failed.length} announcement(s) not published: ${failed[0].error}`);
  return { sent: sent.length, failed: failed.length };
}

/** Queues one announcement per soundbox gateway for a paid order, then tries to publish it. */
export async function announce(orderId: number, payload: Announcement) {
  const gws = gateways();
  if (!gws.length) return;
  const sql = db().sql;
  const rows: Row[] = [];
  for (const gw of gws) {
    const [row] = await sql<Row>`
      INSERT INTO soundbox_announcements (order_id, gateway_sn, payload)
      VALUES (${orderId}, ${gw}, ${JSON.stringify(payload)}::jsonb)
      ON CONFLICT (order_id, gateway_sn) WHERE order_id IS NOT NULL DO NOTHING
      RETURNING id, order_id, gateway_sn, payload`;
    if (row) rows.push(row);
  }
  try {
    await flush(rows);
  } catch (e) {
    console.error("[soundbox] publish failed:", e instanceof Error ? e.message : e);
  }
}

/** Anything still pending from the last hour, oldest first. Used by the retry schedule. */
export async function pending(): Promise<Row[]> {
  if (!configured()) return [];
  return db().sql<Row>`
    SELECT id, order_id, gateway_sn, payload FROM soundbox_announcements
    WHERE status = 'pending' AND created_at > now() - interval '1 hour'
    ORDER BY created_at LIMIT 50`;
}
