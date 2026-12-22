// The enapoint.com MQTT broker. Meters reach it in one of two ways:
//   1. Acrel IoT EMS forwarding (document 1.1.2 / 1.2.2), logging in as the Acrel account
//      and publishing MeterRealTimeData / EventData to the agreed topics.
//   2. Site gateways (for example the ena-edge Modbus-TCP bridge), each logging in with its own
//      gatewaySn and password, using the ena/v1/<gatewaySn>/... topics below.
//
//   ena/v1/<gw>/telemetry  gateway -> enapoint   Array<MeterRealTimeData>   QoS 1
//   ena/v1/<gw>/events     gateway -> enapoint   EventData                  QoS 1
//   ena/v1/<gw>/status     gateway -> enapoint   {"state":"ONLINE"|"OFFLINE"} QoS 1, retained, also the Will
//   ena/v1/<gw>/ack        gateway -> enapoint   {id, success, errorCode, errorMsg, data} QoS 1
//   ena/v1/<gw>/cmd        enapoint -> gateway   {id, gatewaySn, meterSn, method, value} QoS 1
//
// The "notifier" login (NOTIFIER_MQTT_USERNAME / NOTIFIER_MQTT_PASSWORD) is how
// www.enapoint.com tells a soundbox gateway that a payment arrived. It may publish
// only ANNOUNCE messages, only to ena/v1/<gw>/cmd, and may not subscribe to anything.
import net from 'node:net';
import tls from 'node:tls';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { Aedes } from 'aedes';

const TOPIC = /^ena\/v1\/([A-Za-z0-9_.-]{1,64})\/(telemetry|events|status|ack|cmd)$/;

export function hashPassword(password, salt = crypto.randomBytes(16)) {
  const hash = crypto.scryptSync(String(password), salt, 32);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const [, salt, hash] = stored.split('$');
  const expected = Buffer.from(hash, 'base64');
  const actual = crypto.scryptSync(String(password ?? ''), Buffer.from(salt, 'base64'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** Keep only readings that belong to the gateway that sent them, so one gateway cannot bill another's meters. */
function ownReadings(gatewaySn, body) {
  const items = Array.isArray(body) ? body : [body];
  return items.filter((r) => r && String(r.gatewaySn ?? gatewaySn) === gatewaySn)
    .map((r) => ({ ...r, gatewaySn, meterNo: `${gatewaySn}_${r.meterSn}` }));
}

export async function startBroker({ cfg, repo, ingest, commands, logger = console }) {
  const broker = await Aedes.createBroker({ drainTimeout: 30000, maxTopicLevels: 8, maxClientsIdLength: 64 });

  broker.authenticate = (client, username, password, done) => {
    (async () => {
      const pass = password ? password.toString('utf8') : '';
      if (cfg.acrelUsername && username === cfg.acrelUsername) {
        // No password set means the login is off, not open: this login can report readings for every meter.
        if (!cfg.acrelPassword || !safeEqual(pass, cfg.acrelPassword)) return false;
        client.ena = { role: 'acrel' };
        return true;
      }
      if (cfg.notifierUsername && cfg.notifierPassword && username === cfg.notifierUsername) {
        if (!safeEqual(pass, cfg.notifierPassword)) return false;
        client.ena = { role: 'notifier' };
        return true;
      }
      const gw = username && (await repo.getGateway(username));
      if (!gw || gw.transport !== 'mqtt' || !verifyPassword(pass, gw.password_hash)) return false;
      client.ena = { role: 'gateway', gatewaySn: gw.gateway_sn };
      return true;
    })().then(
      (ok) => done(ok ? null : Object.assign(new Error('Bad username or password'), { returnCode: 4 }), ok),
      (err) => { logger.error?.(`[broker] auth error: ${err.message}`); done(Object.assign(err, { returnCode: 3 }), false); });
  };

  broker.authorizeSubscribe = (client, sub, done) => {
    const m = sub.topic.match(TOPIC);
    if (client.ena?.role === 'gateway' && m && m[1] === client.ena.gatewaySn && m[2] === 'cmd') return done(null, { ...sub, qos: Math.min(sub.qos, 1) });
    return done(new Error(`not allowed to subscribe to ${sub.topic}`));
  };

  // Messages are processed here, before PUBACK is sent, so a reading is stored before the sender forgets it.
  broker.authorizePublish = (client, packet, done) => {
    const topic = packet.topic;
    const role = client?.ena?.role;
    let job = null;
    if (role === 'notifier') {
      const m = topic.match(TOPIC);
      let method = '';
      try { method = JSON.parse(packet.payload.toString('utf8'))?.method; } catch { /* not JSON */ }
      if (m && m[2] === 'cmd' && method === 'ANNOUNCE') return done(null);
      return done(new Error(`not allowed to publish to ${topic}`));
    }
    if (role === 'acrel' && (topic === cfg.topicRealtime || topic === cfg.topicEvents)) {
      job = () => (topic === cfg.topicEvents ? ingest.events(JSON.parse(packet.payload)) : ingest.realtime(JSON.parse(packet.payload)));
    } else {
      const m = topic.match(TOPIC);
      const gw = m && m[1];
      const ownTopic = m && (role === 'gateway' ? gw === client.ena.gatewaySn : client === null && m[2] === 'status');
      if (!ownTopic || m[2] === 'cmd') return done(new Error(`not allowed to publish to ${topic}`));
      const body = () => JSON.parse(packet.payload.toString('utf8'));
      if (m[2] === 'telemetry') job = () => ingest.realtime(ownReadings(gw, body()));
      if (m[2] === 'events') job = () => ingest.events(ownReadings(gw, body()));
      if (m[2] === 'ack') job = () => commands.handleAck(gw, body());
      if (m[2] === 'status') job = () => repo.setGatewayOnline(gw, String(body().state).toUpperCase() === 'ONLINE');
    }
    if (!job) return done(new Error(`not allowed to publish to ${topic}`));
    Promise.resolve().then(job).catch((err) => logger.error?.(`[broker] ${topic}: ${err.message}`)).finally(() => done(null));
  };

  // Gateways never receive each other's traffic; only cmd topics are delivered.
  broker.authorizeForward = (client, packet) => (packet.topic.endsWith('/cmd') ? packet : null);

  broker.on('clientDisconnect', (client) => {
    if (client.ena?.role === 'gateway') repo.setGatewayOnline(client.ena.gatewaySn, false).catch(() => {});
  });

  const servers = [];
  if (cfg.port) {
    const s = net.createServer(broker.handle);
    await new Promise((r) => s.listen(cfg.port, cfg.host, r));
    servers.push(s);
    logger.info?.(`[broker] MQTT listening on ${cfg.host}:${s.address().port}`);
  }
  // The certificate may not exist yet on a new server, and it is replaced every few weeks.
  // So look for it regularly: start listening once it is there, and use a renewed one
  // without dropping the gateways that are connected.
  let tlsTimer = null;
  if (cfg.tlsPort && cfg.tlsKeyFile && cfg.tlsCertFile) {
    let server = null;
    let loaded = '';
    const checkCertificate = async () => {
      try {
        const options = { key: fs.readFileSync(cfg.tlsKeyFile), cert: fs.readFileSync(cfg.tlsCertFile) };
        const found = `${options.key}${options.cert}`;
        if (found === loaded) return;
        if (server) {
          server.setSecureContext(options);
          logger.info?.('[broker] MQTTS certificate renewed');
        } else {
          const s = tls.createServer(options, broker.handle);
          await new Promise((resolve, reject) => { s.once('error', reject); s.listen(cfg.tlsPort, cfg.host, resolve); });
          server = s;
          servers.push(s);
          logger.info?.(`[broker] MQTTS listening on ${cfg.host}:${s.address().port}`);
        }
        loaded = found;
      } catch (err) {
        logger.warn?.(`[broker] MQTTS certificate or port not ready, trying again: ${err.message}`);
      }
    };
    await checkCertificate();
    let checking = false;
    tlsTimer = setInterval(() => {
      if (checking) return;
      checking = true;
      checkCertificate().finally(() => { checking = false; });
    }, cfg.tlsCheckMs || 30000);
    tlsTimer.unref();
  } else if (!servers.length) logger.warn?.('[broker] no MQTT listener: set MQTT_TLS_KEY_FILE and MQTT_TLS_CERT_FILE (or MQTT_BROKER_PORT on a private network)');

  const publish = (gatewaySn, payload) => new Promise((resolve, reject) => {
    broker.publish({ cmd: 'publish', topic: `ena/v1/${gatewaySn}/cmd`, payload: Buffer.from(JSON.stringify(payload)), qos: 1, retain: false, dup: false },
      (err) => (err ? reject(err) : resolve()));
  });
  commands.attachBroker(publish);

  return {
    broker,
    servers,
    port: servers[0]?.address().port,
    close: async () => {
      clearInterval(tlsTimer);
      await Promise.all(servers.map((s) => new Promise((r) => s.close(() => r()))));
      await new Promise((r) => broker.close(() => r()));
    },
  };
}
