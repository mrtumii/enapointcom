// ena-edge: a site bridge between Modbus-TCP meters and the enapoint.com MQTT broker.
//
//   meters (Modbus-TCP, or RS485 behind a Modbus-TCP converter)
//        │ poll registers every pollSeconds          ▲ write relay register on command
//        ▼                                           │
//   ena-edge ──► ena/v1/<gw>/telemetry  (Acrel MeterRealTimeData array)
//            ──► ena/v1/<gw>/status     (retained; Will = OFFLINE)
//            ──► ena/v1/<gw>/ack        (result of each command)
//            ◄── ena/v1/<gw>/cmd        (Acrel Control object + id: REFRESH, FORCESWITCH, SWITCH,
//                                         and ANNOUNCE: "payment received" for the soundbox)
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import path from 'node:path';
import mqtt from 'mqtt';
import ModbusRTU from 'modbus-serial';
import { decode, validateMap } from './codec.js';

function loadMap(ref, baseDir) {
  if (ref && typeof ref === 'object') return ref;
  return JSON.parse(fs.readFileSync(path.resolve(baseDir, ref), 'utf8'));
}

/** One Modbus-TCP connection per host:port, with requests run one at a time. */
class Link {
  constructor(host, port, timeoutMs, Client) {
    this.host = host;
    this.port = port;
    this.timeoutMs = timeoutMs;
    this.Client = Client;
    this.client = null;
    this.chain = Promise.resolve();
  }
  async #ensure() {
    if (this.client?.isOpen) return this.client;
    const c = new this.Client();
    await c.connectTCP(this.host, { port: this.port });
    c.setTimeout(this.timeoutMs);
    this.client = c;
    return c;
  }
  run(unitId, fn) {
    const job = this.chain.then(async () => {
      try {
        const c = await this.#ensure();
        c.setID(unitId);
        return await fn(c);
      } catch (err) {
        try { this.client?.close(() => {}); } catch { /* ignore */ }
        this.client = null;
        throw err;
      }
    });
    this.chain = job.catch(() => {});
    return job;
  }
  close() { try { this.client?.close(() => {}); } catch { /* ignore */ } }
}

/** Plays the optional chime, then speaks the text. Arguments are passed without a shell. */
function speak(sound, text, run = execFile) {
  const exec = (cmd, args) => new Promise((resolve, reject) => {
    run(cmd, args, { timeout: 30000 }, (err) => (err ? reject(err) : resolve()));
  });
  const chime = sound.chime ? exec(sound.chimeCommand || 'aplay', ['-q', sound.chime]).catch(() => {}) : Promise.resolve();
  return chime.then(() => exec(sound.command || 'espeak-ng', (sound.args || ['-v', 'en', '-s', '150', '{text}']).map((a) => (a === '{text}' ? text : a))));
}

export async function startBridge(cfg, { logger = console, baseDir = process.cwd(), Client = ModbusRTU, connect = mqtt.connect, run = execFile } = {}) {
  const gw = cfg.gatewaySn;
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(gw || '')) throw new Error('gatewaySn must be 1-64 letters, digits, _ . -');
  const base = `ena/v1/${gw}`;

  const maps = {};
  for (const [model, ref] of Object.entries(cfg.models || {})) {
    maps[model] = validateMap(loadMap(ref, baseDir), `model ${model}`);
    if (maps[model].missing.length) logger.warn?.(`[edge] ${model}: no address yet for ${maps[model].missing.join(', ')} (skipped)`);
    if (!maps[model].relay) logger.warn?.(`[edge] ${model}: relay register not mapped, switch commands will be refused`);
  }
  const links = new Map();
  const meters = (cfg.meters || []).map((m) => {
    if (!maps[m.model]) throw new Error(`meter ${m.meterSn}: unknown model ${m.model}`);
    const key = `${m.host}:${m.port || 502}`;
    if (!links.has(key)) links.set(key, new Link(m.host, m.port || 502, cfg.modbusTimeoutMs || 3000, Client));
    return { ...m, meterSn: String(m.meterSn), unitId: m.unitId ?? 1, map: maps[m.model], link: links.get(key) };
  });

  const client = connect(cfg.mqtt.url, {
    username: gw,
    password: cfg.mqtt.password,
    clientId: `ena-edge-${gw}`,
    clean: false,                // keep subscriptions and queued QoS 1 commands across reconnects
    reconnectPeriod: 5000,
    keepalive: 60,
    ca: cfg.mqtt.caFile ? fs.readFileSync(path.resolve(baseDir, cfg.mqtt.caFile)) : undefined,
    will: { topic: `${base}/status`, payload: JSON.stringify({ state: 'OFFLINE' }), qos: 1, retain: true },
  });
  const pub = (topic, body) => new Promise((resolve, reject) => {
    client.publish(`${base}/${topic}`, JSON.stringify(body), { qos: 1, retain: topic === 'status' }, (err) => (err ? reject(err) : resolve()));
  });

  async function readMeter(m) {
    const now = new Date().toISOString();
    const row = { gatewaySn: gw, meterSn: m.meterSn, meterNo: `${gw}_${m.meterSn}`, source: 'REALTIME', createTime: now };
    try {
      await m.link.run(m.unitId, async (c) => {
        for (const f of m.map.fields) {
          const words = f.type.endsWith('32') ? 2 : 1;
          const res = f.function === 'input' ? await c.readInputRegisters(f.address, words) : await c.readHoldingRegisters(f.address, words);
          const v = decode(res.data, f.type, f.wordOrder || m.map.wordOrder) * (f.scale ?? 1);
          row[f.name] = Math.round(v * 10000) / 10000;
        }
      });
      row.state = 'ONLINE';
    } catch (err) {
      logger.warn?.(`[edge] meter ${m.meterSn} at ${m.host}: ${err.message}`);
      for (const f of m.map.fields) delete row[f.name]; // never send half a reading
      row.state = 'OFFLINE';
    }
    return row;
  }

  async function poll(only = null) {
    const rows = [];
    for (const m of meters) if (!only || m.meterSn === only) rows.push(await readMeter(m));
    if (rows.length && client.connected) await pub('telemetry', rows);
    return rows;
  }

  // QoS 1 is at-least-once, so the same announcement can arrive twice; say it once.
  const announced = new Set();
  async function announce(cmd, reply) {
    const text = String(cmd.value?.text || '').replace(/[^\p{L}\p{N} .,:;!?₦$%'()-]/gu, '').slice(0, 300).trim().replace(/^-+/, '');
    if (!text) return reply(false, '1002', 'Announcement has no text');
    if (announced.has(String(cmd.id))) return reply(true, '', '', { duplicate: true });
    announced.add(String(cmd.id));
    if (announced.size > 500) announced.delete(announced.values().next().value);
    logger.info?.(`[edge] ANNOUNCE ${cmd.id}: ${text}`);
    if (!cfg.soundbox) return reply(false, 'SOUNDBOX_NOT_CONFIGURED', 'No "soundbox" section in config.json');
    try {
      await speak(cfg.soundbox, text, run);
      return reply(true, '', '', { spoken: true });
    } catch (err) {
      return reply(false, 'SOUNDBOX_FAILED', err.message);
    }
  }

  async function execute(cmd) {
    const reply = (success, errorCode = '', errorMsg = '', data = null) => pub('ack', { id: cmd.id, success: success ? '1' : '0', errorCode, errorMsg, data });
    const m = meters.find((x) => x.meterSn === String(cmd.meterSn));
    if (String(cmd.gatewaySn) !== gw) return reply(false, '4903', 'Gateway does not exist');
    if (cmd.method === 'ANNOUNCE') return announce(cmd, reply);
    if (!m) return reply(false, '36006', 'Device does not exist');
    try {
      if (cmd.method === 'REFRESH') {
        const [row] = await poll(m.meterSn);
        return reply(row.state === 'ONLINE', row.state === 'ONLINE' ? '' : '4904', row.state === 'ONLINE' ? '' : 'Meter did not answer', { meterSn: m.meterSn });
      }
      let on;
      if (cmd.method === 'FORCESWITCH') on = String(cmd.value?.ForceSwitch) === '1';
      else if (cmd.method === 'SWITCH') on = String(cmd.value?.Switch) === '1';
      else return reply(false, '10015', `Invalid interface: ${cmd.method}`);
      const relay = m.map.relay;
      if (!relay) return reply(false, 'RELAY_NOT_MAPPED', `Relay register for model ${m.model} is not in the register map`);
      const value = on ? relay.on : relay.off;
      await m.link.run(m.unitId, (c) => (relay.function === 'coil' ? c.writeCoil(relay.address, Boolean(value)) : c.writeRegister(relay.address, value)));
      await reply(true, '', '', { meterSn: m.meterSn, relay: on ? 'on' : 'off' });
      await poll(m.meterSn).catch(() => {}); // report the new switch state straight away
      return null;
    } catch (err) {
      return reply(false, '4706', `The device execution result is failure: ${err.message}`);
    }
  }

  client.on('connect', () => {
    logger.info?.(`[edge] connected to ${cfg.mqtt.url} as ${gw}`);
    pub('status', { state: 'ONLINE', meters: meters.length }).catch(() => {});
    client.subscribe(`${base}/cmd`, { qos: 1 }, (err) => err && logger.error?.(`[edge] subscribe: ${err.message}`));
  });
  client.on('message', (topic, payload) => {
    if (topic !== `${base}/cmd`) return;
    let cmd;
    try { cmd = JSON.parse(payload.toString('utf8')); } catch { return; }
    execute(cmd).catch((err) => logger.error?.(`[edge] command ${cmd.id}: ${err.message}`));
  });
  client.on('error', (err) => logger.error?.(`[edge] mqtt: ${err.message}`));

  let timer = null;
  const loop = async () => {
    try { await poll(); } catch (err) { logger.error?.(`[edge] poll: ${err.message}`); }
    timer = setTimeout(loop, (cfg.pollSeconds || 60) * 1000);
  };
  client.once('connect', () => { if (!timer) loop(); });

  return {
    client,
    poll,
    stop: async () => {
      clearTimeout(timer);
      timer = -1;
      await pub('status', { state: 'OFFLINE' }).catch(() => {});
      await new Promise((r) => client.end(false, {}, r));
      for (const l of links.values()) l.close();
    },
  };
}
