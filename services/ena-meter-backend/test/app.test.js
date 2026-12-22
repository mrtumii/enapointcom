import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp, parseCsv } from '../src/app.js';
import { CommandRouter } from '../src/services/commands.js';
import { BillingService } from '../src/services/billing.js';
import { PaymentService, verifyStripeSignature } from '../src/services/payments.js';
import { IngestService } from '../src/services/ingest.js';
import { MemoryRepo, FakeAcrel, silent } from './memoryRepo.js';

const config = {
  corsOrigins: ['https://www.enapoint.com'],
  adminApiKey: 'admin-key',
  ingest: { secret: 's3cret', allowedIps: [], timeOffset: '+08:00' },
  billing: { defaultTariff: { NGN: 300, USD: 0.3 }, lowCreditKwh: 5 },
  payments: { paystackSecret: 'sk_paystack', stripeSecret: '', stripeWebhookSecret: 'whsec_test', callbackUrl: '' },
};

async function start() {
  const repo = new MemoryRepo();
  const acrel = new FakeAcrel();
  const commands = new CommandRouter({ repo, acrel, logger: silent });
  const billing = new BillingService({ repo, commands, logger: silent });
  const fakeFetch = async () => ({ json: async () => ({ status: true, data: { authorization_url: 'https://checkout.paystack.com/abc' } }) });
  const payments = new PaymentService({ repo, config, fetchImpl: fakeFetch });
  const ingest = new IngestService({ repo, billing, timeOffset: '+08:00', logger: silent });
  const app = createApp({ config, repo, ingest, billing, payments, commands, logger: silent });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (method, path, body, headers = {}) => fetch(base + path, {
    method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  }).then(async (r) => ({ status: r.status, body: await r.text().then((t) => { try { return JSON.parse(t); } catch { return t; } }), headers: r.headers }));
  return { repo, acrel, server, call };
}

const ADMIN = { 'x-api-key': 'admin-key' };

test('end to end: register, ingest, top up via Paystack webhook', async () => {
  const { repo, acrel, server, call } = await start();
  try {
    assert.equal((await call('POST', '/api/admin/meters', { gateway_sn: 'G1', meter_sn: '1' })).status, 401);
    const bulk = await call('POST', '/api/admin/meters/bulk', 'gateway_sn,meter_sn,display_number,currency,tariff_per_kwh\nG1,1,45128890231,NGN,250\nG1,,bad,NGN,250', { ...ADMIN, 'Content-Type': 'text/csv' });
    assert.equal(bulk.body.data.registered, 1);
    assert.equal(bulk.body.data.errors[0].row, 3);

    assert.equal((await call('POST', '/ingest/acrel/wrong/realtime', [])).status, 404);
    const ing = await call('POST', '/ingest/acrel/s3cret/realtime', [
      { meterNo: 'G1_1', gatewaySn: 'G1', meterSn: '1', state: 'ONLINE', EPI: 100, createTime: '2027-01-01 10:00:00', source: 'REALTIME' },
      { meterNo: 'X_9', gatewaySn: 'X', meterSn: '9', EPI: 1, createTime: '2027-01-01 10:00:00' },
    ]);
    assert.equal(ing.body.success, '1');
    assert.deepEqual(ing.body.data, { received: 2, ok: 1, duplicate: 0, unregistered: 1, errors: 0 });

    const ev = await call('POST', '/ingest/acrel/s3cret/events', { createTime: '2027-01-01 10:01:00', meterSn: '1', gatewaySn: 'G1', list: [{ code: 'UHIGH1', level: '1', message: { en_US: 'Overvoltage warning' } }] });
    assert.equal(ev.body.data.received, 1);
    assert.equal(repo.events[0].meter_id, 1);

    const pubView = await call('GET', '/api/public/meters/45128890231', undefined, { Origin: 'https://www.enapoint.com' });
    assert.equal(pubView.headers.get('access-control-allow-origin'), 'https://www.enapoint.com');
    assert.equal(pubView.body.data.online, true);
    assert.equal(pubView.body.data.gateway_sn, undefined); // internal ids are not exposed

    assert.equal((await call('POST', '/api/public/topups', { meter: '45128890231', amount: 5000, email: 'bad' })).status, 400);
    const topup = await call('POST', '/api/public/topups', { meter: '45128890231', amount: 5000, email: 'ada@example.com' });
    assert.equal(topup.body.data.kwh, 20);
    assert.equal(topup.body.data.checkoutUrl, 'https://checkout.paystack.com/abc');
    const ref = topup.body.data.reference;

    const evt = JSON.stringify({ event: 'charge.success', data: { reference: ref, amount: 500000, currency: 'NGN' } });
    assert.equal((await call('POST', '/webhooks/paystack', evt, { 'x-paystack-signature': 'nope' })).status, 401);
    const sig = crypto.createHmac('sha512', 'sk_paystack').update(evt).digest('hex');
    assert.equal((await call('POST', '/webhooks/paystack', evt, { 'x-paystack-signature': sig })).status, 200);
    assert.equal((await call('POST', '/webhooks/paystack', evt, { 'x-paystack-signature': sig })).status, 200); // retry is harmless
    assert.equal(repo.meters[0].balance_kwh, 20);
    assert.equal((await call('GET', `/api/public/topups/${ref}`)).body.data.status, 'paid');

    const ctl = await call('POST', '/api/admin/meters/45128890231/control', { action: 'off' }, ADMIN);
    assert.equal(ctl.body.success, '1');
    assert.deepEqual(acrel.calls.at(-1), { gatewaySn: 'G1', meterSn: '1', on: false });
    assert.equal(repo.meters[0].auto_cut, false); // manual cut is not auto-reconnected

    const adj = await call('POST', '/api/admin/meters/45128890231/adjust', { kwh: -1.5, note: 'meter test' }, ADMIN);
    assert.equal(adj.body.data.balance_kwh, 18.5);

    // www.enapoint.com: ready check before a payment, credit after it.
    const path = '/api/admin/meters/45128890231';
    assert.equal((await call('POST', `${path}/credit`, { reference: 'ENA-ORDER1', kwh: 5 })).status, 401);
    assert.deepEqual((await call('GET', `${path}/ready`, undefined, ADMIN)).body.data, { ready: true, reason: '' });
    acrel.enabled = false;
    assert.deepEqual((await call('GET', `${path}/ready`, undefined, ADMIN)).body.data, { ready: false, reason: 'relay_control_off' });
    acrel.enabled = true;
    assert.equal((await call('POST', `${path}/credit`, { reference: 'ENA-ORDER1', kwh: -5 }, ADMIN)).status, 400);
    const order = { reference: 'ENA-ORDER1', kwh: 5, amount: 1250, currency: 'NGN' };
    assert.equal((await call('POST', `${path}/credit`, order, ADMIN)).body.data.status, 'credited');
    assert.equal((await call('POST', `${path}/credit`, order, ADMIN)).body.data.status, 'already_credited');
    assert.equal(repo.meters[0].balance_kwh, 23.5);
    assert.equal((await call('POST', `${path}/credit`, { ...order, kwh: 6 }, ADMIN)).status, 409);

    assert.equal((await call('POST', '/ingest/acrel/s3cret/realtime', '{not json')).status, 400);
  } finally {
    server.close();
  }
});

test('stripe signature check', () => {
  const body = '{"type":"checkout.session.completed"}';
  const t = Math.floor(Date.now() / 1000);
  const v1 = crypto.createHmac('sha256', 'whsec_test').update(`${t}.${body}`).digest('hex');
  assert.equal(verifyStripeSignature(body, `t=${t},v1=${v1}`, 'whsec_test'), true);
  assert.equal(verifyStripeSignature(body, `t=${t - 1000},v1=${v1}`, 'whsec_test'), false);
  assert.equal(verifyStripeSignature(body, `t=${t},v1=00`, 'whsec_test'), false);
});

test('csv parser', () => {
  assert.deepEqual(parseCsv('A,B\n1,2\n\n3,4'), [{ a: '1', b: '2' }, { a: '3', b: '4' }]);
});
