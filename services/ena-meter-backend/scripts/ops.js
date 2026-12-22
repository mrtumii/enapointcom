// Everyday jobs for deploy/ena, run inside the app container against its own API.
const [job, ...args] = process.argv.slice(2);
const base = `http://127.0.0.1:${process.env.PORT || 8080}/api/admin`;

async function call(path, body) {
  const res = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-api-key': process.env.ADMIN_API_KEY, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const json = await res.json();
  if (json.success !== '1') throw new Error(json.errorMsg);
  return json.data;
}

const jobs = {
  async gateway(gateway_sn, option) {
    if (!gateway_sn) throw new Error('Usage: ./ena gateway <gatewaySn> [--new-password]');
    const g = await call('/gateways', { gateway_sn, transport: 'mqtt', rotate_password: option === '--new-password' });
    console.log(`Gateway ${g.gateway_sn} is registered.`);
    if (g.mqtt_password) console.log(`MQTT username: ${g.mqtt_username}\nMQTT password: ${g.mqtt_password}\nThe password is shown only once.`);
    else console.log('It already had a password. Add --new-password to replace it.');
  },
  async meter(gateway_sn, meter_sn, display_number, tariff_per_kwh, currency = 'NGN') {
    if (!(Number(tariff_per_kwh) > 0)) throw new Error('Usage: ./ena meter <gatewaySn> <meterSn> <number customers see> <tariff per kWh> [NGN|USD]');
    const m = await call('/meters', { gateway_sn, meter_sn, display_number, tariff_per_kwh, currency });
    console.log(`Meter ${m.display_number} is registered at ${m.tariff_per_kwh} ${m.currency} per kWh.\nIts balance is ${m.balance_kwh} kWh. At 0, power goes off at the first reading and stays off until a top-up.`);
  },
  async show(number) {
    if (!number) throw new Error('Usage: ./ena show <meter number>');
    const m = await call(`/meters/${encodeURIComponent(number)}`);
    const { ready, reason } = await call(`/meters/${encodeURIComponent(number)}/ready`);
    console.log(`Balance: ${m.balance_kwh} kWh\nPower: ${m.relay_state}\nConnection: ${m.comm_state || 'never connected'}\nLast seen: ${m.last_seen_at || 'never'}\nMeter total: ${m.last_epi ?? 'no reading yet'} kWh\nCan sell units: ${ready ? 'yes' : `no (${reason})`}`);
  },
};

if (!jobs[job]) throw new Error(`Unknown job: ${job}`);
await jobs[job](...args).catch((err) => { console.error(err.message); process.exit(1); });
