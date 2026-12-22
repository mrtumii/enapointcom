/*
 * The ENA meter service (services/ena-meter-backend). It keeps each prepaid meter's
 * credit in kWh, deducts the energy the meter reports, and switches the relay off at
 * zero and on again after a top-up, over MQTT or Acrel's remote control.
 *
 * Units sold on www.enapoint.com are credited here because Acrel's API can switch and
 * refresh a meter but documents no command that loads credit onto it.
 * Set ENA_METER_BACKEND_URL (https://…) and ENA_METER_BACKEND_KEY (its ADMIN_API_KEY).
 */

const env = (name: string) => (process.env[name] || "").trim();
const base = () => env("ENA_METER_BACKEND_URL").replace(/\/+$/, "");
export const meterBackendConfigured = () => Boolean(base() && env("ENA_METER_BACKEND_KEY"));

async function call(path: string, body?: unknown) {
  const res = await fetch(`${base()}/api/admin/meters/${path}`, {
    method: body ? "POST" : "GET",
    headers: { "x-api-key": env("ENA_METER_BACKEND_KEY"), ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8_000),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, ok: res.ok && data?.success === "1", data: data?.data, error: String(data?.errorMsg || `HTTP ${res.status}`) };
}

/** Whether units can be sold to this meter now. "unavailable" means the service didn't answer. */
export async function meterReadiness(meterNumber: string): Promise<"ready" | "not-ready" | "unavailable"> {
  try {
    const r = await call(`${encodeURIComponent(meterNumber)}/ready`);
    if (r.ok) return r.data?.ready ? "ready" : "not-ready";
    if (r.status === 404 && r.error === "Meter not found") return "not-ready";
    console.error("[meter-backend] ready:", r.error);
  } catch (e) {
    console.error("[meter-backend] ready:", e instanceof Error ? e.message : e);
  }
  return "unavailable";
}

/**
 * Adds a paid order's units to the meter. The reference makes it safe to repeat.
 * Throws unless the units were added and the power isn't still waiting to come back on.
 */
export async function creditMeter(meterNumber: string, order: { reference: string; kwh: number; amount: number; currency: string }) {
  const r = await call(`${encodeURIComponent(meterNumber)}/credit`, order);
  if (!r.ok) throw new Error(`Meter service: ${r.error}`);
  if (!r.data?.applied) throw new Error("Meter service: credit added, but the meter hasn't confirmed it is switched on yet");
}

export type BackendMeter = { balance_kwh: number; comm_state: string | null; last_seen_at: string | null; last_epi: number | null };

/** The meter's credit and last contact, or null when the service doesn't know it or can't answer. */
export async function backendMeter(meterNumber: string): Promise<BackendMeter | null> {
  if (!meterBackendConfigured()) return null;
  const r = await call(encodeURIComponent(meterNumber)).catch(() => null);
  return r?.ok ? r.data : null;
}
