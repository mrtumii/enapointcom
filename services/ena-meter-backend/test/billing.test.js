import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CommandRouter } from '../src/services/commands.js';
import { BillingService, consumptionDelta, decideRelay, quoteKwh } from '../src/services/billing.js';
import { MemoryRepo, FakeAcrel, silent } from './memoryRepo.js';

const reading = (epi, minute, extra = {}) => ({
  meterNo: 'G1_1', gatewaySn: 'G1', meterSn: '1', state: 'ONLINE', source: 'REALTIME',
  ts: new Date(Date.UTC(2027, 0, 1, 10, minute)), epi, p: 1, relay: null, values: { EPI: epi }, ...extra,
});

async function setup() {
  const repo = new MemoryRepo();
  const acrel = new FakeAcrel();
  const notes = [];
  const billing = new BillingService({ repo, commands: new CommandRouter({ repo, acrel, logger: silent }), logger: silent, notifier: (m, kind) => notes.push(kind) });
  const meter = await repo.createMeter({ meter_no: 'G1_1', gateway_sn: 'G1', meter_sn: '1', currency: 'NGN', tariff_per_kwh: 250, low_credit_kwh: 2 });
  return { repo, acrel, billing, meter, notes };
}

test('pure helpers', () => {
  assert.deepEqual(consumptionDelta(null, 10), { kwh: 0, status: 'baseline' });
  assert.deepEqual(consumptionDelta(10, 12.5), { kwh: 2.5, status: 'billed' });
  assert.equal(consumptionDelta(10, 3).status, 'register_reset');
  assert.equal(consumptionDelta(10, 5000).status, 'implausible_jump');
  assert.equal(decideRelay({ balanceKwh: 0, relayState: 'on', autoCut: false }), 'off');
  assert.equal(decideRelay({ balanceKwh: 3, relayState: 'off', autoCut: true }), 'on');
  assert.equal(decideRelay({ balanceKwh: 3, relayState: 'off', autoCut: false }), null); // switched off by staff: stay off
  assert.equal(quoteKwh(5000, 250), 20);
  assert.throws(() => quoteKwh(0, 250));
});

test('baseline, consumption, cut-off at zero, top-up and reconnect', async () => {
  const { repo, acrel, billing, meter, notes } = await setup();
  await repo.createPayment({ reference: 'R1', provider: 'paystack', meter_id: meter.id, amount: 1000, currency: 'NGN', kwh: 4 });
  assert.equal((await billing.creditPayment({ reference: 'R1', amount: 1000, currency: 'NGN' })).status, 'credited');

  assert.equal((await billing.processReading(reading(100, 0))).billing.status, 'baseline');
  let out = await billing.processReading(reading(102.5, 15));
  assert.equal(out.billing.kwh, 2.5);
  assert.equal(repo.meters[0].balance_kwh, 1.5);
  assert.ok(notes.includes('low_credit'));
  assert.equal(acrel.calls.length, 0);

  out = await billing.processReading(reading(104, 30));
  assert.equal(repo.meters[0].balance_kwh, 0); // 1.5 kWh left, 1.5 kWh used
  assert.equal(out.action, 'off');
  assert.deepEqual(acrel.calls.at(-1), { gatewaySn: 'G1', meterSn: '1', on: false });
  assert.equal(repo.meters[0].relay_state, 'off');
  assert.equal(repo.meters[0].auto_cut, true);

  await repo.createPayment({ reference: 'R2', provider: 'paystack', meter_id: meter.id, amount: 2500, currency: 'NGN', kwh: 10 });
  out = await billing.creditPayment({ reference: 'R2', amount: 2500, currency: 'NGN' });
  assert.equal(out.action, 'on');
  assert.equal(repo.meters[0].balance_kwh, 10);
  assert.deepEqual(acrel.calls.at(-1), { gatewaySn: 'G1', meterSn: '1', on: true });
  assert.equal(repo.meters[0].auto_cut, false);
  assert.ok(notes.includes('disconnected') && notes.includes('reconnected'));
});

test('duplicates, old history and register resets are not billed twice', async () => {
  const { repo, billing } = await setup();
  repo.meters[0].balance_kwh = 50;
  await billing.processReading(reading(100, 0));
  await billing.processReading(reading(101, 10));
  assert.equal((await billing.processReading(reading(101, 10))).status, 'duplicate');
  const hist = await billing.processReading(reading(100.5, 5, { source: 'HISTORY' }));
  assert.equal(hist.billing.status, 'stale');
  assert.equal(repo.meters[0].balance_kwh, 49);
  const reset = await billing.processReading(reading(0.2, 20));
  assert.equal(reset.billing.status, 'register_reset');
  assert.equal(repo.meters[0].balance_kwh, 49);
  await billing.processReading(reading(1.2, 30));
  assert.equal(repo.meters[0].balance_kwh, 48);
});

test('payments are idempotent and amounts are checked', async () => {
  const { repo, billing, meter } = await setup();
  await repo.createPayment({ reference: 'R1', provider: 'paystack', meter_id: meter.id, amount: 1000, currency: 'NGN', kwh: 4 });
  await billing.creditPayment({ reference: 'R1', amount: 1000, currency: 'NGN' });
  assert.equal((await billing.creditPayment({ reference: 'R1', amount: 1000, currency: 'NGN' })).status, 'already_paid');
  assert.equal(repo.meters[0].balance_kwh, 4);

  await repo.createPayment({ reference: 'R2', provider: 'paystack', meter_id: meter.id, amount: 1000, currency: 'NGN', kwh: 4 });
  assert.equal((await billing.creditPayment({ reference: 'R2', amount: 10, currency: 'NGN' })).status, 'amount_mismatch');
  assert.equal(repo.payments[1].status, 'failed');
  assert.equal((await billing.creditPayment({ reference: 'NOPE', amount: 1, currency: 'NGN' })).status, 'unknown_reference');
  assert.equal(repo.meters[0].balance_kwh, 4);
});

test('a failed relay command is recorded and does not throw', async () => {
  const { repo, acrel, billing } = await setup();
  repo.meters[0].relay_state = 'on';
  acrel.failNext = true;
  await billing.processReading(reading(10, 0));
  assert.equal(repo.commands[0].status, 'failed');
  assert.equal(repo.commands[0].error_code, '4904');
  assert.equal(repo.meters[0].relay_state, 'on');
});

test('unregistered meters are stored but not billed', async () => {
  const { repo, billing } = await setup();
  const out = await billing.processReading({ ...reading(5, 0), meterNo: 'UNKNOWN_9' });
  assert.equal(out.status, 'unregistered');
  assert.equal(repo.readings.at(-1).meter_id, null);
});

test('website credit: idempotent, checked, and repeated until the meter confirms power', async () => {
  const repo = new MemoryRepo();
  const m = await repo.createMeter({ meter_no: 'G1_1', gateway_sn: 'G1', meter_sn: '1', currency: 'NGN', tariff_per_kwh: 250, low_credit_kwh: 1 });
  Object.assign(repo.meters[0], { relay_state: 'off', auto_cut: true, last_epi: 10 });
  let status = 'sent';
  const sent = [];
  const commands = { switchMethod: 'FORCESWITCH', setRelay: async (meter, on) => { sent.push(on); return { status, transport: 'mqtt' }; } };
  const billing = new BillingService({ repo, commands, logger: silent });
  const order = { reference: 'ENA-ORDER1', kwh: 17.368, amount: 5000, currency: 'NGN' };

  // The gateway never acknowledges: the credit counts once, but the order isn't finished.
  const first = await billing.creditOrder(m.id, order);
  assert.deepEqual([first.status, first.applied], ['credited', false]);
  assert.equal(repo.meters[0].relay_state, 'off');
  assert.equal(repo.meters[0].auto_cut, true);

  // The website repeats the call and this time the meter confirms.
  status = 'acked';
  const second = await billing.creditOrder(m.id, order);
  assert.deepEqual([second.status, second.applied], ['already_credited', true]);
  assert.equal(repo.meters[0].relay_state, 'on');
  assert.equal(repo.meters[0].balance_kwh, 17.368);
  assert.deepEqual(sent, [true, true]);

  assert.equal((await billing.creditOrder(m.id, { ...order, kwh: 99 })).status, 'reference_conflict');
  assert.equal(repo.meters[0].balance_kwh, 17.368);
});
