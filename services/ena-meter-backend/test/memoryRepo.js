// In-memory stand-in for PgRepo, used by tests.
export class MemoryRepo {
  constructor() {
    this.meters = [];
    this.readings = [];
    this.events = [];
    this.ledger = [];
    this.payments = [];
    this.commands = [];
    this.stations = [];
  }
  async ping() {}
  async transaction(fn) { return fn(this); }
  async findMeter(id) { return this.meters.find((m) => m.meter_no === String(id) || m.display_number === String(id)) && { ...this.meters.find((m) => m.meter_no === String(id) || m.display_number === String(id)) }; }
  async lockMeterByNo(no) { const m = this.meters.find((x) => x.meter_no === no); return m && { ...m }; }
  async lockMeterById(id) { const m = this.meters.find((x) => x.id === id); return m && { ...m }; }
  async updateMeter(id, fields) { Object.assign(this.meters.find((m) => m.id === id), fields); }
  async createMeter(m) {
    const row = { id: this.meters.length + 1, balance_kwh: 0, last_epi: null, last_epi_at: null, relay_state: 'unknown',
      auto_cut: false, comm_state: null, last_seen_at: null, active: true, ...m };
    this.meters.push(row);
    return { ...row };
  }
  async insertReading(r) {
    if (this.readings.some((x) => x.meter_no === r.meter_no && +x.ts === +r.ts && x.source === r.source)) return false;
    this.readings.push(r);
    return true;
  }
  async insertEvent(e) { this.events.push(e); }
  async insertLedger(l) {
    if (l.reference && this.ledger.some((x) => x.reference === l.reference)) return false;
    this.ledger.push(l);
    return true;
  }
  async getLedgerByReference(ref) { return this.ledger.find((l) => l.reference === ref); }
  async insertCommand(c) { this.commands.push({ ...c, status: 'queued' }); return this.commands.length; }
  async updateCommand(id, f) { Object.assign(this.commands[id - 1], f); }
  async getGateway(sn) { return this.gateways?.find((g) => g.gateway_sn === String(sn)); }
  async upsertGateway(g) {
    this.gateways ??= [];
    const cur = this.gateways.find((x) => x.gateway_sn === g.gateway_sn);
    if (cur) Object.assign(cur, { ...g, password_hash: g.password_hash ?? cur.password_hash });
    else this.gateways.push({ online: false, ...g });
    return { ...this.gateways.find((x) => x.gateway_sn === g.gateway_sn) };
  }
  async setGatewayOnline(sn, online) { const g = await this.getGateway(sn); if (g) g.online = online; }
  async createPayment(p) { const row = { status: 'pending', ...p }; this.payments.push(row); return row; }
  async setPaymentCheckout(ref, url) { this.payments.find((p) => p.reference === ref).checkout_url = url; }
  async lockPayment(ref) { const p = this.payments.find((x) => x.reference === ref); return p && { ...p }; }
  async markPayment(ref, status, raw) { Object.assign(this.payments.find((p) => p.reference === ref), { status, raw }); }
  async getPayment(ref) { return this.payments.find((p) => p.reference === ref); }
  async listLedger(id) { return this.ledger.filter((l) => l.meter_id === id); }
  async listReadings(id) { return this.readings.filter((r) => r.meter_id === id); }
  async listEvents(id) { return this.events.filter((e) => e.meter_id === id); }
  async createStation(s) { const row = { id: this.stations.length + 1, ...s }; this.stations.push(row); return row; }
}

/** Stands in for AcrelClient.control(). */
export class FakeAcrel {
  constructor() { this.calls = []; this.failNext = false; this.enabled = true; }
  async control(gatewaySn, meterSn, method, value) {
    if (this.failNext) { this.failNext = false; throw Object.assign(new Error('Gateway offline'), { code: '4904' }); }
    if (method === 'REFRESH') this.calls.push({ gatewaySn, meterSn, refresh: true });
    else this.calls.push({ gatewaySn, meterSn, on: String(value.ForceSwitch ?? value.Switch) === '1' });
    return null;
  }
}

export const silent = { info() {}, warn() {}, error() {} };
