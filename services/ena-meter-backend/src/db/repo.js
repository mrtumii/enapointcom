// PostgreSQL repository. Services only use the methods below, so tests can
// swap in the in-memory repository in test/memoryRepo.js.
import pg from 'pg';

const numeric = (v) => (v === null || v === undefined ? null : Number(v));
const mapMeter = (r) =>
  r && {
    ...r,
    tariff_per_kwh: numeric(r.tariff_per_kwh),
    balance_kwh: numeric(r.balance_kwh),
    low_credit_kwh: numeric(r.low_credit_kwh),
    last_epi: numeric(r.last_epi),
  };

class Queries {
  constructor(q) { this.q = q; }

  async findMeter(identifier) {
    const { rows } = await this.q(
      'SELECT * FROM meters WHERE meter_no = $1 OR display_number = $1 LIMIT 1', [String(identifier)]);
    return mapMeter(rows[0]);
  }
  async lockMeterByNo(meterNo) {
    const { rows } = await this.q('SELECT * FROM meters WHERE meter_no = $1 FOR UPDATE', [meterNo]);
    return mapMeter(rows[0]);
  }
  async lockMeterById(id) {
    const { rows } = await this.q('SELECT * FROM meters WHERE id = $1 FOR UPDATE', [id]);
    return mapMeter(rows[0]);
  }
  async updateMeter(id, fields) {
    const keys = Object.keys(fields);
    if (!keys.length) return;
    const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
    await this.q(`UPDATE meters SET ${sets} WHERE id = $1`, [id, ...keys.map((k) => fields[k])]);
  }
  async createMeter(m) {
    const { rows } = await this.q(
      `INSERT INTO meters (meter_no, gateway_sn, meter_sn, display_number, station_id, customer_id, parent_meter_id,
                           currency, tariff_per_kwh, low_credit_kwh)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (meter_no) DO UPDATE SET display_number = EXCLUDED.display_number, station_id = EXCLUDED.station_id,
         customer_id = EXCLUDED.customer_id, currency = EXCLUDED.currency, tariff_per_kwh = EXCLUDED.tariff_per_kwh,
         low_credit_kwh = EXCLUDED.low_credit_kwh
       RETURNING *`,
      [m.meter_no, m.gateway_sn, m.meter_sn, m.display_number ?? null, m.station_id ?? null, m.customer_id ?? null,
       m.parent_meter_id ?? null, m.currency, m.tariff_per_kwh, m.low_credit_kwh]);
    return mapMeter(rows[0]);
  }
  async insertReading(r) {
    const { rowCount } = await this.q(
      `INSERT INTO readings (meter_id, meter_no, ts, source, comm_state, epi, p_kw, data)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (meter_no, ts, source) DO UPDATE SET meter_id = EXCLUDED.meter_id
         WHERE readings.meter_id IS NULL AND EXCLUDED.meter_id IS NOT NULL`, // a re-send after registration counts once
      [r.meter_id, r.meter_no, r.ts, r.source, r.comm_state, r.epi, r.p_kw, r.data]);
    return rowCount > 0; // false = duplicate delivery
  }
  async insertEvent(e) {
    await this.q(
      `INSERT INTO events (meter_id, gateway_sn, meter_sn, ts, code, level, message_en, raw)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [e.meter_id, e.gateway_sn, e.meter_sn, e.ts, e.code, e.level, e.message_en, e.raw]);
  }
  async insertLedger(l) {
    const { rowCount } = await this.q(
      `INSERT INTO ledger (meter_id, ts, kind, kwh, amount, currency, reference, balance_after, note)
       VALUES ($1, COALESCE($2, now()), $3,$4,$5,$6,$7,$8,$9) ON CONFLICT (reference) DO NOTHING`,
      [l.meter_id, l.ts ?? null, l.kind, l.kwh, l.amount ?? null, l.currency ?? null, l.reference ?? null, l.balance_after, l.note ?? null]);
    return rowCount > 0;
  }
  async getLedgerByReference(reference) {
    const { rows } = await this.q('SELECT meter_id, kwh FROM ledger WHERE reference = $1', [reference]);
    return rows[0];
  }
  async insertCommand(c) {
    const { rows } = await this.q(
      'INSERT INTO commands (meter_id, method, value, reason) VALUES ($1,$2,$3,$4) RETURNING id',
      [c.meter_id, c.method, c.value, c.reason ?? null]);
    return rows[0].id;
  }
  async updateCommand(id, fields) {
    await this.q(
      `UPDATE commands SET status = $2, error_code = $3, error_msg = $4, transport = COALESCE($5, transport),
         sent_at = COALESCE(sent_at, now()), acked_at = CASE WHEN $2 = 'acked' THEN now() ELSE acked_at END
       WHERE id = $1`,
      [id, fields.status, fields.error_code ?? null, fields.error_msg ?? null, fields.transport ?? null]);
  }
  async getGateway(gatewaySn) {
    const { rows } = await this.q('SELECT * FROM gateways WHERE gateway_sn = $1', [String(gatewaySn)]);
    return rows[0];
  }
  async upsertGateway(g) {
    const { rows } = await this.q(
      `INSERT INTO gateways (gateway_sn, station_id, transport, password_hash) VALUES ($1,$2,$3,$4)
       ON CONFLICT (gateway_sn) DO UPDATE SET station_id = EXCLUDED.station_id, transport = EXCLUDED.transport,
         password_hash = COALESCE(EXCLUDED.password_hash, gateways.password_hash)
       RETURNING gateway_sn, station_id, transport, online, last_status_at, created_at`,
      [g.gateway_sn, g.station_id ?? null, g.transport, g.password_hash ?? null]);
    return rows[0];
  }
  async setGatewayOnline(gatewaySn, online) {
    await this.q('UPDATE gateways SET online = $2, last_status_at = now() WHERE gateway_sn = $1', [gatewaySn, online]);
  }
  async createPayment(p) {
    const { rows } = await this.q(
      `INSERT INTO payments (reference, provider, meter_id, amount, currency, kwh, email, phone)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [p.reference, p.provider, p.meter_id, p.amount, p.currency, p.kwh, p.email ?? null, p.phone ?? null]);
    return rows[0];
  }
  async setPaymentCheckout(reference, url) {
    await this.q('UPDATE payments SET checkout_url = $2 WHERE reference = $1', [reference, url]);
  }
  async lockPayment(reference) {
    const { rows } = await this.q('SELECT * FROM payments WHERE reference = $1 FOR UPDATE', [reference]);
    const p = rows[0];
    return p && { ...p, amount: Number(p.amount), kwh: Number(p.kwh) };
  }
  async markPayment(reference, status, raw) {
    await this.q(
      `UPDATE payments SET status = $2, raw = $3, paid_at = CASE WHEN $2 = 'paid' THEN now() ELSE paid_at END WHERE reference = $1`,
      [reference, status, raw ?? null]);
  }
  async getPayment(reference) {
    const { rows } = await this.q('SELECT reference, status, amount, currency, kwh, created_at, paid_at FROM payments WHERE reference = $1', [reference]);
    return rows[0];
  }
  async listReadings(meterId, from, to, limit = 500) {
    const { rows } = await this.q(
      `SELECT ts, source, comm_state, epi, p_kw, data FROM readings
       WHERE meter_id = $1 AND ts >= $2 AND ts < $3 ORDER BY ts DESC LIMIT $4`, [meterId, from, to, limit]);
    return rows;
  }
  async listEvents(meterId, limit = 100) {
    const { rows } = await this.q(
      'SELECT ts, code, level, message_en, acknowledged FROM events WHERE meter_id = $1 ORDER BY ts DESC LIMIT $2', [meterId, limit]);
    return rows;
  }
  async listLedger(meterId, limit = 100) {
    const { rows } = await this.q(
      'SELECT ts, kind, kwh, amount, currency, reference, balance_after FROM ledger WHERE meter_id = $1 ORDER BY ts DESC LIMIT $2', [meterId, limit]);
    return rows;
  }
  async stationReport(stationId, from, to) {
    const { rows } = await this.q(
      `SELECT
         (SELECT COUNT(*) FROM meters WHERE station_id = $1) AS meters,
         (SELECT COALESCE(SUM(-l.kwh),0) FROM ledger l JOIN meters m ON m.id = l.meter_id
            WHERE m.station_id = $1 AND l.kind = 'consumption' AND l.ts >= $2 AND l.ts < $3) AS kwh_consumed,
         (SELECT COALESCE(SUM(l.kwh),0) FROM ledger l JOIN meters m ON m.id = l.meter_id
            WHERE m.station_id = $1 AND l.kind = 'topup' AND l.ts >= $2 AND l.ts < $3) AS kwh_sold,
         (SELECT COALESCE(SUM(p.amount),0) FROM payments p JOIN meters m ON m.id = p.meter_id
            WHERE m.station_id = $1 AND p.status = 'paid' AND p.paid_at >= $2 AND p.paid_at < $3) AS revenue,
         (SELECT string_agg(DISTINCT p.currency, ',') FROM payments p JOIN meters m ON m.id = p.meter_id
            WHERE m.station_id = $1 AND p.status = 'paid' AND p.paid_at >= $2 AND p.paid_at < $3) AS currencies`,
      [stationId, from, to]);
    const r = rows[0];
    return { meters: Number(r.meters), kwh_consumed: Number(r.kwh_consumed), kwh_sold: Number(r.kwh_sold), revenue: Number(r.revenue), currencies: r.currencies };
  }
  async createStation(s) {
    const { rows } = await this.q(
      'INSERT INTO stations (name, country, owner_name, owner_email) VALUES ($1,$2,$3,$4) RETURNING *',
      [s.name, s.country, s.owner_name ?? null, s.owner_email ?? null]);
    return rows[0];
  }
}

export class PgRepo extends Queries {
  constructor(databaseUrl) {
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 10 });
    pool.on('error', (err) => console.error(`[db] ${err.message}`)); // a dropped idle connection is replaced, not fatal
    super((text, params) => pool.query(text, params));
    this.pool = pool;
  }
  /** Runs fn inside a transaction; fn receives a repo bound to that transaction. */
  async transaction(fn) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(new Queries((t, p) => client.query(t, p)));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
  ping() { return this.pool.query('SELECT 1'); }
  close() { return this.pool.end(); }
}
