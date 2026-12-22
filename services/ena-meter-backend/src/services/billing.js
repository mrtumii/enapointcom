// Platform-side prepaid billing.
//
// The Acrel EMS document gives readings, alarms and relay control, but no API
// to load credit onto the meter. So Enapoint keeps each meter's balance in kWh:
//   - a paid top-up adds kWh (amount / tariff)
//   - each new reading deducts the rise in the EPI register (positive active energy)
//   - at zero balance the relay is opened through Acrel; a top-up closes it again

import { relayCommand } from './commands.js';

export const MAX_PLAUSIBLE_DELTA_KWH = 2000; // larger jumps are flagged, not billed

const round4 = (n) => Math.round(n * 10000) / 10000;

/** Energy to bill between two register reads. */
export function consumptionDelta(lastEpi, epi) {
  if (epi === null || epi === undefined) return { kwh: 0, status: 'no_register' };
  if (lastEpi === null || lastEpi === undefined) return { kwh: 0, status: 'baseline' };
  const d = round4(epi - lastEpi);
  if (d < 0) return { kwh: 0, status: 'register_reset' };
  if (d > MAX_PLAUSIBLE_DELTA_KWH) return { kwh: 0, status: 'implausible_jump' };
  return { kwh: d, status: 'billed' };
}

/** What the relay should do. Only reconnects meters that billing itself cut. */
export function decideRelay({ balanceKwh, relayState, autoCut }) {
  if (balanceKwh <= 0 && relayState !== 'off') return 'off';
  if (balanceKwh > 0 && relayState === 'off' && autoCut) return 'on';
  return null;
}

export function quoteKwh(amount, tariffPerKwh) {
  if (!(amount > 0)) throw new Error('amount must be greater than 0');
  if (!(tariffPerKwh > 0)) throw new Error('meter has no tariff');
  return round4(amount / tariffPerKwh);
}

export class BillingService {
  /** commands: a CommandRouter (MQTT gateways or Acrel HTTP). */
  constructor({ repo, commands, logger = console, notifier = null }) {
    this.repo = repo;
    this.commands = commands;
    this.log = logger;
    this.notify = notifier; // optional (meter, kind, data) => void, for SMS / WhatsApp alerts
  }

  /** Store one normalised reading, bill consumption and switch the relay if needed. */
  async processReading(r) {
    const outcome = await this.repo.transaction(async (tx) => {
      const meter = await tx.lockMeterByNo(r.meterNo);
      const inserted = await tx.insertReading({
        meter_id: meter?.id ?? null, meter_no: r.meterNo, ts: r.ts, source: r.source,
        comm_state: r.state, epi: r.epi, p_kw: r.p, data: r.values,
      });
      if (!meter) return { status: 'unregistered' };
      if (!inserted) return { status: 'duplicate' };

      const fields = {};
      const isNewest = !meter.last_seen_at || r.ts >= new Date(meter.last_seen_at);
      if (isNewest) {
        fields.last_seen_at = r.ts;
        if (r.state) fields.comm_state = r.state;
        if (r.relay) fields.relay_state = r.relay;
      }

      let balance = meter.balance_kwh;
      let billing = { kwh: 0, status: 'stale' };
      const newerThanBilled = !meter.last_epi_at || r.ts > new Date(meter.last_epi_at);
      if (r.epi !== null && newerThanBilled) {
        billing = consumptionDelta(meter.last_epi, r.epi);
        fields.last_epi = r.epi;
        fields.last_epi_at = r.ts;
        if (billing.kwh > 0) {
          balance = round4(balance - billing.kwh);
          fields.balance_kwh = balance;
          await tx.insertLedger({ meter_id: meter.id, ts: r.ts, kind: 'consumption', kwh: -billing.kwh, balance_after: balance });
        } else if (billing.status === 'register_reset' || billing.status === 'implausible_jump') {
          await tx.insertLedger({ meter_id: meter.id, ts: r.ts, kind: 'adjustment', kwh: 0, balance_after: balance,
            note: `${billing.status}: EPI ${meter.last_epi} -> ${r.epi}, not billed` });
        }
      }
      await tx.updateMeter(meter.id, fields);

      const relayState = fields.relay_state ?? meter.relay_state;
      const action = decideRelay({ balanceKwh: balance, relayState, autoCut: meter.auto_cut });
      const lowCredit = balance > 0 && balance <= meter.low_credit_kwh && meter.balance_kwh > meter.low_credit_kwh;
      return { status: 'ok', meter: { ...meter, ...fields, balance_kwh: balance }, billing, action, lowCredit };
    });

    if (outcome.action) await this.setRelay(outcome.meter, outcome.action === 'on', 'balance');
    if (outcome.lowCredit && this.notify) this.notify(outcome.meter, 'low_credit', { balanceKwh: outcome.meter.balance_kwh });
    return outcome;
  }

  /** Credit a confirmed payment. Safe to call more than once for the same reference. */
  async creditPayment({ reference, amount, currency, raw }) {
    const outcome = await this.repo.transaction(async (tx) => {
      const p = await tx.lockPayment(reference);
      if (!p) return { status: 'unknown_reference' };
      if (p.status === 'paid') return { status: 'already_paid' };
      if (String(currency).toUpperCase() !== p.currency || Number(amount) + 1e-9 < p.amount) {
        await tx.markPayment(reference, 'failed', raw);
        return { status: 'amount_mismatch', expected: { amount: p.amount, currency: p.currency }, got: { amount, currency } };
      }
      const meter = await tx.lockMeterById(p.meter_id);
      const balance = round4(meter.balance_kwh + p.kwh);
      const added = await tx.insertLedger({ meter_id: meter.id, kind: 'topup', kwh: p.kwh, amount: p.amount,
        currency: p.currency, reference, balance_after: balance });
      if (!added) return { status: 'already_paid' };
      await tx.updateMeter(meter.id, { balance_kwh: balance });
      await tx.markPayment(reference, 'paid', raw);
      const action = decideRelay({ balanceKwh: balance, relayState: meter.relay_state, autoCut: meter.auto_cut });
      return { status: 'credited', kwh: p.kwh, meter: { ...meter, balance_kwh: balance }, action };
    });
    if (outcome.action) await this.setRelay(outcome.meter, outcome.action === 'on', 'topup');
    return outcome;
  }

  /**
   * Credit units that www.enapoint.com has already been paid for. The website's order
   * reference makes it idempotent, so the website can safely repeat a call it got no
   * answer to. The same reference for another meter or amount is refused.
   */
  async creditOrder(meterId, { reference, kwh, amount, currency }) {
    const outcome = await this.repo.transaction(async (tx) => {
      const meter = await tx.lockMeterById(meterId);
      const balance = round4(meter.balance_kwh + kwh);
      const added = await tx.insertLedger({ meter_id: meter.id, kind: 'topup', kwh, amount, currency, reference,
        balance_after: balance, note: 'www.enapoint.com' });
      if (!added) {
        const row = await tx.getLedgerByReference(reference);
        const same = row && String(row.meter_id) === String(meter.id) && Number(row.kwh) === kwh;
        return { status: same ? 'already_credited' : 'reference_conflict', meter };
      }
      await tx.updateMeter(meter.id, { balance_kwh: balance });
      return { status: 'credited', meter: { ...meter, balance_kwh: balance } };
    });
    if (outcome.status === 'reference_conflict') return outcome;
    // Also on a repeat: an earlier attempt may have added the credit but failed to switch the meter on.
    const m = outcome.meter;
    const action = decideRelay({ balanceKwh: m.balance_kwh, relayState: m.relay_state, autoCut: m.auto_cut });
    const relay = action ? await this.setRelay(m, action === 'on', 'topup') : null;
    const applied = !relay || (relay.ok && !(relay.status === 'sent' && relay.transport === 'mqtt'));
    return { ...outcome, relay, applied };
  }

  /** Manual correction by staff (positive or negative kWh). */
  async adjust(meterId, kwh, note) {
    return this.repo.transaction(async (tx) => {
      const meter = await tx.lockMeterById(meterId);
      if (!meter) throw new Error('meter not found');
      const balance = round4(meter.balance_kwh + Number(kwh));
      await tx.insertLedger({ meter_id: meterId, kind: 'adjustment', kwh: Number(kwh), balance_after: balance, note });
      await tx.updateMeter(meterId, { balance_kwh: balance });
      return { balance_kwh: balance };
    });
  }

  /** Send a relay command and record it. Never throws: failures are logged and stored. */
  async setRelay(meter, on, reason) {
    const { method, value } = relayCommand(this.commands.switchMethod, on);
    const cmdId = await this.repo.insertCommand({ meter_id: meter.id, method, value, reason: `${reason}:${on ? 'on' : 'off'}` });
    try {
      const res = await this.commands.setRelay(meter, on, cmdId);
      await this.repo.updateCommand(cmdId, { status: res.status, transport: res.transport });
      // Published over MQTT but not acknowledged: the meter may not have acted. Keep the old relay
      // state (and auto_cut when switching on), so the next reading or top-up sends it again.
      const unconfirmed = res.status === 'sent' && res.transport === 'mqtt';
      if (!unconfirmed) await this.repo.updateMeter(meter.id, { relay_state: on ? 'on' : 'off', auto_cut: !on && reason !== 'manual' });
      else if (!on) await this.repo.updateMeter(meter.id, { auto_cut: reason !== 'manual' });
      if (this.notify) this.notify(meter, on ? 'reconnected' : 'disconnected', { reason });
      return { ok: true, status: res.status, transport: res.transport };
    } catch (err) {
      this.log.error?.(`[billing] relay ${on ? 'on' : 'off'} failed for ${meter.meter_no}: ${err.message}`);
      await this.repo.updateCommand(cmdId, { status: 'failed', error_code: err.code ?? null, error_msg: err.message });
      return { ok: false, error: err.message };
    }
  }
}
