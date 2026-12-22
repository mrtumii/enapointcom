// Runs only when TEST_DATABASE_URL points at an empty PostgreSQL database.
//   TEST_DATABASE_URL=postgres://ena@127.0.0.1:55432/ena_meters npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import pg from 'pg';
import { PgRepo } from '../src/db/repo.js';
import { CommandRouter } from '../src/services/commands.js';
import { BillingService } from '../src/services/billing.js';
import { FakeAcrel, silent } from './memoryRepo.js';

const url = process.env.TEST_DATABASE_URL;

test('PostgreSQL repository end to end', { skip: !url && 'set TEST_DATABASE_URL to run' }, async () => {
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await admin.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  await admin.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8')); // re-runnable
  await admin.end();

  const repo = new PgRepo(url);
  try {
    const acrel = new FakeAcrel();
    const billing = new BillingService({ repo, commands: new CommandRouter({ repo, acrel, logger: silent }), logger: silent });
    const st = await repo.createStation({ name: 'Apo Station 1', country: 'NG', owner_name: 'Test Owner' });
    const m = await repo.createMeter({ meter_no: 'G1_1', gateway_sn: 'G1', meter_sn: '1', display_number: '45128890231',
      station_id: st.id, currency: 'NGN', tariff_per_kwh: 250, low_credit_kwh: 2 });
    assert.equal(m.balance_kwh, 0);
    assert.equal((await repo.findMeter('45128890231')).meter_no, 'G1_1');

    await repo.createPayment({ reference: 'R1', provider: 'paystack', meter_id: m.id, amount: 1000, currency: 'NGN', kwh: 4 });
    assert.equal((await billing.creditPayment({ reference: 'R1', amount: 1000, currency: 'NGN', raw: { ok: 1 } })).status, 'credited');
    assert.equal((await billing.creditPayment({ reference: 'R1', amount: 1000, currency: 'NGN' })).status, 'already_paid');

    const r = (epi, min) => ({ meterNo: 'G1_1', state: 'ONLINE', source: 'REALTIME', ts: new Date(Date.UTC(2027, 0, 1, 10, min)), epi, p: 1, relay: 'on', values: { EPI: epi } });
    await billing.processReading(r(100, 0));
    assert.equal((await billing.processReading(r(100, 0))).status, 'duplicate');
    await billing.processReading(r(103, 10));
    const out = await billing.processReading(r(105, 20));
    assert.equal(out.action, 'off');
    const after = await repo.findMeter('G1_1');
    assert.equal(after.balance_kwh, -1);
    assert.equal(after.relay_state, 'off');
    assert.equal(after.auto_cut, true);

    // Website order: the unique reference holds under simultaneous calls.
    const order = { reference: 'ENA-WEB001', kwh: 3, amount: 750, currency: 'NGN' };
    const runs = await Promise.all([1, 2, 3, 4].map(() => billing.creditOrder(m.id, order)));
    assert.deepEqual(runs.map((x) => x.status).sort(), ['already_credited', 'already_credited', 'already_credited', 'credited']);
    assert.equal((await repo.findMeter('G1_1')).balance_kwh, 2);

    const report = await repo.stationReport(st.id, new Date('2020-01-01'), new Date('2100-01-01'));
    assert.deepEqual({ ...report }, { meters: 1, kwh_consumed: 5, kwh_sold: 7, revenue: 1000, currencies: 'NGN' });
    assert.equal((await repo.listLedger(m.id)).length, 4);
    assert.equal((await repo.listReadings(m.id, new Date('2020-01-01'), new Date('2100-01-01'))).length, 3);
  } finally {
    await repo.close();
  }
});
