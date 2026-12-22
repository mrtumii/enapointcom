// Checks a running server the way a real site uses it: over the public https and MQTT addresses,
// with a simulated gateway and meter. It touches only its own test meter, and removes it afterwards.
import mqtt from 'mqtt';
import pg from 'pg';

const { API_DOMAIN, MQTT_DOMAIN, ADMIN_API_KEY, DATABASE_URL } = process.env;
const run = Date.now();
const GATEWAY = `SELFTEST-${run}`;
const METER = `SELFTEST-M-${run}`;
const api = `https://${API_DOMAIN}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const post = async (path, body) => {
  const res = await fetch(`${api}/api/admin${path}`, {
    method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(25000),
    headers: { 'x-api-key': ADMIN_API_KEY, 'content-type': 'application/json' }, body: body && JSON.stringify(body),
  });
  const json = await res.json();
  if (json.success !== '1') throw new Error(json.errorMsg);
  return json.data;
};
const connect = (username, password) => new Promise((resolve, reject) => {
  const c = mqtt.connect(`mqtts://${MQTT_DOMAIN}:8883`, { username, password, reconnectPeriod: 0, connectTimeout: 10000 });
  c.once('connect', () => resolve(c));
  c.once('error', (err) => { c.end(true); reject(err); });
  c.once('close', () => reject(new Error('connection closed')));
});
async function until(what, fn, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await sleep(200); }
  throw new Error(`timed out: ${what}`);
}
async function step(name, fn) {
  try { const out = await fn(); console.log(`PASS  ${name}`); return out; } catch (err) {
    console.log(`FAIL  ${name}: ${err.cause?.message || err.message}`);
    throw Object.assign(new Error('stopped'), { reported: true });
  }
}

const db = new pg.Client({ connectionString: DATABASE_URL });
await db.connect();
let gateway;
let failed = false;
try {
  await step(`${api} answers with a valid certificate`, async () => {
    // A new server may still be waiting for its certificate.
    for (let left = 12; ; left -= 1) {
      try {
        const r = await fetch(`${api}/health`, { signal: AbortSignal.timeout(10000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return;
      } catch (err) { if (!left) throw err; await sleep(5000); }
    }
  });
  await step('a wrong admin key is refused', async () => {
    const r = await fetch(`${api}/api/admin/meters/x`, { headers: { 'x-api-key': 'wrong' } });
    if (r.status !== 401) throw new Error(`HTTP ${r.status}`);
  });
  const { mqtt_password: password } = await step('a gateway and meter can be registered', async () => {
    const g = await post('/gateways', { gateway_sn: GATEWAY, transport: 'mqtt' });
    await post('/meters', { gateway_sn: GATEWAY, meter_sn: '1', display_number: METER, tariff_per_kwh: 1 });
    return g;
  });
  gateway = await step(`the gateway connects to mqtts://${MQTT_DOMAIN}:8883`, async () => {
    for (let left = 8; ; left -= 1) {
      try { return await connect(GATEWAY, password); } catch (err) { if (!left) throw err; await sleep(5000); }
    }
  });
  await step('a wrong MQTT password is refused', async () => {
    const c = await connect(GATEWAY, 'wrong').catch(() => null);
    if (c) { c.end(true); throw new Error('it was accepted'); }
  });

  let power = true;
  let total = 100;
  const topic = `ena/v1/${GATEWAY}`;
  const report = () => gateway.publishAsync(`${topic}/telemetry`, JSON.stringify([{ gatewaySn: GATEWAY, meterSn: '1', state: 'ONLINE',
    source: 'REALTIME', createTime: new Date().toISOString(), EPI: total, SwitchSta: power ? 0 : 1 }]), { qos: 1 });
  gateway.on('message', (_, payload) => {
    const cmd = JSON.parse(payload);
    if (cmd.method === 'FORCESWITCH' || cmd.method === 'SWITCH') power = String(cmd.value.ForceSwitch ?? cmd.value.Switch) === '1';
    gateway.publish(`${topic}/ack`, JSON.stringify({ id: cmd.id, success: '1', errorCode: '', errorMsg: '' }), { qos: 1 });
  });
  await gateway.subscribeAsync(`${topic}/cmd`, { qos: 1 });

  const meter = () => post(`/meters/${METER}`);
  await step('no units are sold before the first reading', async () => {
    if ((await post(`/meters/${METER}/ready`)).ready) throw new Error('the meter was marked ready');
  });
  const credit = (n) => post(`/meters/${METER}/credit`, { reference: `SELFTEST-${run}-${n}`, kwh: 2, amount: 0, currency: 'NGN' });
  await step('a top-up is added once, even when it is sent twice', async () => {
    await credit(1);
    await credit(1);
    if ((await meter()).balance_kwh !== 2) throw new Error(`balance is ${(await meter()).balance_kwh}, expected 2`);
  });
  await step('the first reading makes the meter ready', async () => {
    await report();
    await until('ready', async () => (await post(`/meters/${METER}/ready`)).ready);
  });
  await step('power goes off when the credit is used up', async () => {
    total += 2.5;
    await report();
    await until('switch-off', async () => !power && (await meter()).relay_state === 'off');
  });
  await step('power comes back after a top-up', async () => {
    const out = await credit(2);
    if (!out.applied || !power) throw new Error('the meter did not confirm');
    if (out.balance_kwh !== 1.5) throw new Error(`balance is ${out.balance_kwh}, expected 1.5`);
  });
} catch (err) {
  failed = true;
  if (!err.reported) console.log(`FAIL  ${err.message}`);
} finally {
  if (gateway) await gateway.endAsync().catch(() => {});
  await sleep(500); // let the broker record the disconnect first
  const own = 'SELECT id FROM meters WHERE gateway_sn = $1';
  await db.query('BEGIN');
  for (const table of ['commands', 'ledger', 'events', 'readings']) await db.query(`DELETE FROM ${table} WHERE meter_id IN (${own})`, [GATEWAY]);
  for (const table of ['meters', 'gateways']) await db.query(`DELETE FROM ${table} WHERE gateway_sn = $1`, [GATEWAY]);
  await db.query('COMMIT');
  await db.end();
}
console.log(failed ? '\nNot ready yet. Fix the FAIL line above and run this again.' : '\nAll checks passed. The test meter was simulated and has been removed.');
process.exit(failed ? 1 : 0);
