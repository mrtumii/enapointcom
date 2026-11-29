// Turns Acrel payloads into clean objects. Acrel sends numbers as numbers or
// strings, and both "createTime" and "CreateTime" (document note in 1.1.1).

const toNum = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** "2022-07-08 16:55:00" + "+08:00" -> Date. Accepts ISO strings too. */
export function parseAcrelTime(value, offset = '+00:00') {
  if (!value) return null;
  const s = String(value).trim().replace(/\s+/, ' ');
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  const d = m
    ? new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] || '00'}${offset}`)
    : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

const KNOWN = new Set(['gatewaySn', 'meterSn', 'meterNo', 'state', 'source', 'createTime', 'CreateTime']);

export function normalizeReading(raw, offset) {
  if (!raw || typeof raw !== 'object') throw new Error('reading must be an object');
  const gatewaySn = raw.gatewaySn != null ? String(raw.gatewaySn) : null;
  const meterSn = raw.meterSn != null ? String(raw.meterSn) : null;
  const meterNo = raw.meterNo != null ? String(raw.meterNo) : gatewaySn && meterSn ? `${gatewaySn}_${meterSn}` : null;
  if (!meterNo) throw new Error('reading has no meterNo or gatewaySn/meterSn');

  const values = {};
  for (const [k, v] of Object.entries(raw)) {
    if (KNOWN.has(k)) continue;
    const n = toNum(v);
    values[k] = n === null ? v : n;
  }
  const switchSta = toNum(raw.SwitchSta); // Appendix: 0-on 1-off
  return {
    gatewaySn,
    meterSn,
    meterNo,
    state: raw.state ? String(raw.state).toUpperCase() : null, // ONLINE | OFFLINE
    source: raw.source ? String(raw.source).toUpperCase() : 'REALTIME', // REALTIME | HISTORY
    ts: parseAcrelTime(raw.createTime ?? raw.CreateTime, offset) || new Date(),
    epi: toNum(raw.EPI), // positive total active energy, kWh
    epe: toNum(raw.EPE), // reverse total active energy, kWh
    p: toNum(raw.P), // total active power, kW
    relay: switchSta === 0 ? 'on' : switchSta === 1 ? 'off' : null,
    values,
  };
}

export function normalizeEvent(raw, offset) {
  if (!raw || typeof raw !== 'object') throw new Error('event must be an object');
  const ts = parseAcrelTime(raw.createTime ?? raw.CreateTime, offset) || new Date();
  const gatewaySn = raw.gatewaySn != null ? String(raw.gatewaySn) : null;
  const meterSn = raw.meterSn != null ? String(raw.meterSn) : null;
  const items = Array.isArray(raw.list) ? raw.list : [];
  return items.map((e) => ({
    ts,
    gatewaySn,
    meterSn,
    meterNo: gatewaySn && meterSn ? `${gatewaySn}_${meterSn}` : null,
    code: e.code != null ? String(e.code) : 'UNKNOWN',
    level: e.level != null ? String(e.level) : null,
    messageEn: e.message?.en_US ?? (typeof e.message === 'string' ? e.message : null),
    raw: e,
  }));
}

/** Accepts one reading, an array, or a JSON string of either. */
export function asArray(body) {
  const b = typeof body === 'string' ? JSON.parse(body) : body;
  return Array.isArray(b) ? b : [b];
}
