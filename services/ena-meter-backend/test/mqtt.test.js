// End to end over real sockets:
//   Modbus-TCP meter simulator -> ena-edge bridge -> enapoint.com MQTT broker -> billing
//   -> cut-off command over MQTT -> bridge writes the relay register -> ack -> top-up -> reconnect
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import tls from 'node:tls';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import mqtt from 'mqtt';
import ModbusRTU from 'modbus-serial';
import { startBroker, hashPassword, verifyPassword } from '../src/mqtt/broker.js';
import { CommandRouter } from '../src/services/commands.js';
import { BillingService } from '../src/services/billing.js';
import { IngestService } from '../src/services/ingest.js';
import { startBridge } from '../edge/bridge.js';
import { decode, encode, validateMap } from '../edge/codec.js';
import { MemoryRepo, FakeAcrel, silent } from './memoryRepo.js';

const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const waitFor = async (fn, ms = 6000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await new Promise((r) => setTimeout(r, 50)); }
  throw new Error('timed out waiting for condition');
};

// Test register map. Real addresses come from the meter model's Acrel Modbus manual.
const MAP = {
  wordOrder: 'BE',
  fields: [
    { name: 'Ua', address: 10, type: 'uint16', scale: 0.1 },
    { name: 'EPI', address: 100, type: 'uint32', scale: 0.01 },
    { name: 'P', address: 110, type: 'float32', scale: 1 },
    { name: 'SwitchSta', address: 20, type: 'uint16', scale: 1 },
    { name: 'Ib', address: null, type: 'uint16', scale: 0.01 },
  ],
  relay: { function: 'register', address: 30, on: 1, off: 0 },
};

function startMeterSim(port) {
  const regs = {};
  const set = (addr, words) => words.forEach((w, i) => { regs[addr + i] = w; });
  set(10, encode(2301, 'uint16'));
  set(100, encode(10000, 'uint32'));   // 100.00 kWh
  set(110, encode(1.25, 'float32'));
  set(20, [0]);                        // relay closed (on)
  const writes = [];
  const vector = {
    getHoldingRegister: (addr) => regs[addr] ?? 0,
    getInputRegister: (addr) => regs[addr] ?? 0,
    setRegister: (addr, value) => {
      writes.push({ addr, value });
      regs[addr] = value;
      if (addr === 30) regs[20] = value === 1 ? 0 : 1;
    },
  };
  const server = new ModbusRTU.ServerTCP(vector, { host: '127.0.0.1', port, unitID: 1 });
  server.on('socketError', () => {});
  return { regs, set, writes, close: () => new Promise((r) => server.close(r)) };
}

test('codec and password helpers', () => {
  assert.equal(decode(encode(123456, 'uint32'), 'uint32'), 123456);
  assert.equal(decode(encode(123456, 'uint32', 'LE'), 'uint32', 'LE'), 123456);
  assert.equal(decode(encode(-5, 'int16'), 'int16'), -5);
  assert.ok(Math.abs(decode(encode(3.14, 'float32'), 'float32') - 3.14) < 1e-6);
  assert.throws(() => validateMap({ fields: [{ name: 'EPI', address: null, type: 'uint32' }] }), /EPI/);
  const v = validateMap(MAP);
  assert.deepEqual(v.missing, ['Ib']);
  assert.ok(v.relay);
  const h = hashPassword('secret');
  assert.ok(verifyPassword('secret', h));
  assert.ok(!verifyPassword('nope', h));
});

test('Modbus-TCP meter -> ena-edge -> MQTT -> billing -> relay command and ack', async () => {
  const repo = new MemoryRepo();
  const acrel = new FakeAcrel();
  const commands = new CommandRouter({ repo, acrel, ackTimeoutMs: 4000, logger: silent });
  const billing = new BillingService({ repo, commands, logger: silent });
  const ingest = new IngestService({ repo, billing, timeOffset: '+00:00', logger: silent });

  await repo.upsertGateway({ gateway_sn: 'GW1', transport: 'mqtt', password_hash: hashPassword('pw') });
  const meter = await repo.createMeter({ meter_no: 'GW1_1', gateway_sn: 'GW1', meter_sn: '1', currency: 'NGN', tariff_per_kwh: 250, low_credit_kwh: 0.5 });
  await billing.adjust(meter.id, 1, 'opening credit');

  const mqttPort = await freePort();
  const broker = await startBroker({
    cfg: { host: '127.0.0.1', port: mqttPort, acrelUsername: 'acrel', acrelPassword: 'apw', topicRealtime: 'acrel/realtime', topicEvents: 'acrel/events' },
    repo, ingest, commands, logger: silent,
  });
  const modbusPort = await freePort();
  const sim = startMeterSim(modbusPort);
  const bridge = await startBridge({
    gatewaySn: 'GW1',
    mqtt: { url: `mqtt://127.0.0.1:${mqttPort}`, password: 'pw' },
    pollSeconds: 3600,
    models: { T: MAP },
    meters: [{ meterSn: '1', model: 'T', host: '127.0.0.1', port: modbusPort, unitId: 1 }, { meterSn: '2', model: 'T', host: '127.0.0.1', port: await freePort(), unitId: 1 }],
  }, { logger: silent });

  try {
    // First poll on connect sets the billing baseline and reports the relay as on.
    await waitFor(() => repo.meters[0].last_epi === 100);
    assert.equal(repo.meters[0].relay_state, 'on');
    assert.equal(repo.gateways[0].online, true);
    const first = repo.readings.find((r) => r.meter_no === 'GW1_1');
    assert.equal(first.data.Ua, 230.1);
    assert.equal(first.data.P, 1.25);
    // Meter 2 does not answer: reported OFFLINE with no energy register.
    await waitFor(() => repo.readings.some((r) => r.meter_no === 'GW1_2' && r.comm_state === 'OFFLINE' && r.epi === null));

    // 1.5 kWh used with 1 kWh of credit -> cut-off command over MQTT -> relay register written -> ack.
    sim.set(100, encode(10150, 'uint32'));
    await bridge.poll();
    await waitFor(() => repo.commands[0]?.status === 'acked');
    assert.equal(repo.commands[0].transport, 'mqtt');
    assert.deepEqual(sim.writes.at(-1), { addr: 30, value: 0 });
    assert.equal(repo.meters[0].balance_kwh, -0.5);
    assert.equal(repo.meters[0].relay_state, 'off');
    assert.equal(acrel.calls.length, 0); // nothing went through Acrel HTTP

    // Top-up -> reconnect over MQTT.
    await repo.createPayment({ reference: 'R1', provider: 'paystack', meter_id: meter.id, amount: 2500, currency: 'NGN', kwh: 10 });
    const out = await billing.creditPayment({ reference: 'R1', amount: 2500, currency: 'NGN' });
    assert.equal(out.status, 'credited');
    await waitFor(() => repo.commands[1]?.status === 'acked');
    assert.deepEqual(sim.writes.at(-1), { addr: 30, value: 1 });
    assert.equal(sim.regs[20], 0);
    await waitFor(() => repo.readings.filter((r) => r.meter_no === 'GW1_1').at(-1).data.SwitchSta === 0);

    // REFRESH routes to the gateway and is acknowledged.
    assert.equal((await commands.refresh(repo.meters[0], 99)).status, 'acked');
    // A command for a meter the gateway does not have is refused by the gateway.
    await assert.rejects(commands.setRelay({ ...repo.meters[0], meter_sn: '9' }, true, 100), (e) => e.code === '36006');
  } finally {
    await bridge.stop();
    await sim.close();
  }

  // Security: bad password refused; a gateway cannot bill another gateway's meters or read its commands.
  try {
    const bad = mqtt.connect(`mqtt://127.0.0.1:${mqttPort}`, { username: 'GW1', password: 'wrong', reconnectPeriod: 0 });
    const err = await new Promise((r) => { bad.on('error', r); bad.on('connect', () => r(null)); });
    assert.ok(err && /Bad username or password|Not authorized/i.test(err.message));
    bad.end(true);

    const before = repo.readings.length;
    const spy = mqtt.connect(`mqtt://127.0.0.1:${mqttPort}`, { username: 'GW1', password: 'pw', clientId: 'spy', reconnectPeriod: 0 });
    await new Promise((r) => spy.on('connect', r));
    await new Promise((r) => spy.publish('ena/v1/GW1/telemetry', JSON.stringify([{ gatewaySn: 'OTHER', meterSn: '1', EPI: 5 }]), { qos: 1 }, r));
    assert.equal(repo.readings.length, before);
    const granted = await new Promise((r) => spy.subscribe('ena/v1/OTHER/cmd', { qos: 1 }, (e, g) => r(e ? [{ qos: 128 }] : g)));
    assert.equal(granted[0].qos, 128);
    spy.end(true);

    // Acrel EMS forwarding over MQTT, in the document's own format.
    const ac = mqtt.connect(`mqtt://127.0.0.1:${mqttPort}`, { username: 'acrel', password: 'apw', reconnectPeriod: 0 });
    await new Promise((r) => ac.on('connect', r));
    await new Promise((r) => ac.publish('acrel/realtime', JSON.stringify([{ meterNo: 'GW1_1', gatewaySn: 'GW1', meterSn: '1', state: 'ONLINE', EPI: 101.5, createTime: '2030-01-01 10:00:00', source: 'REALTIME' }]), { qos: 1 }, r));
    assert.ok(repo.readings.some((r) => +r.ts === Date.UTC(2030, 0, 1, 10)));
    ac.end(true);
  } finally {
    await broker.close();
  }
});

test('a blank Acrel password turns that login off instead of leaving it open', async () => {
  const port = await freePort();
  const broker = await startBroker({
    cfg: { host: '127.0.0.1', port, acrelUsername: 'acrel', acrelPassword: '', topicRealtime: 'acrel/realtime', topicEvents: 'acrel/events' },
    repo: new MemoryRepo(), ingest: {}, commands: { attachBroker() {} }, logger: silent,
  });
  try {
    for (const password of [undefined, '']) {
      const c = mqtt.connect(`mqtt://127.0.0.1:${port}`, { username: 'acrel', password, reconnectPeriod: 0 });
      assert.equal(await new Promise((r) => { c.on('connect', () => r('in')); c.on('error', () => r('refused')); }), 'refused');
      c.end(true);
    }
  } finally {
    await broker.close();
  }
});

test('MQTTS starts once the certificate exists and picks up a renewed one', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ena-tls-'));
  const files = { key: path.join(dir, 'k.pem'), cert: path.join(dir, 'c.pem') };
  const issue = (cn) => execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', `/CN=${cn}`, '-keyout', files.key, '-out', files.cert], { stdio: 'ignore' });
  const port = await freePort();
  const servedName = () => new Promise((resolve) => {
    const s = tls.connect({ host: '127.0.0.1', port, rejectUnauthorized: false }, () => { resolve(s.getPeerCertificate().subject.CN); s.destroy(); });
    s.on('error', () => resolve(null));
  });
  const broker = await startBroker({
    cfg: { host: '127.0.0.1', tlsPort: port, tlsKeyFile: files.key, tlsCertFile: files.cert, tlsCheckMs: 50 },
    repo: new MemoryRepo(), ingest: {}, commands: { attachBroker() {} }, logger: silent,
  });
  try {
    assert.equal(await servedName(), null);
    issue('first');
    await waitFor(async () => await servedName() === 'first');
    issue('renewed');
    await waitFor(async () => await servedName() === 'renewed');
  } finally {
    await broker.close();
    fs.rmSync(dir, { recursive: true });
  }
});
