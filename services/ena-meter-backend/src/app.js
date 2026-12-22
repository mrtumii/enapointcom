// HTTP API. Built from injected services so it can be tested without a database.
import express from 'express';
import crypto from 'node:crypto';
import { quoteKwh } from './services/billing.js';
import { verifyPaystackSignature, verifyStripeSignature } from './services/payments.js';
import { hashPassword } from './mqtt/broker.js';

const ok = (res, data = null) => res.json({ success: '1', errorCode: '', errorMsg: '', data });
const fail = (res, status, code, msg) => res.status(status).json({ success: '0', errorCode: code, errorMsg: msg, data: null });
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** Minimal CSV parser for bulk registration (no quoted commas). */
export function parseCsv(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const head = lines[0].split(',').map((h) => h.trim().toLowerCase());
  return lines.slice(1).map((l) => Object.fromEntries(l.split(',').map((v, i) => [head[i], v.trim()])));
}

function publicMeterView(m) {
  return {
    meter: m.display_number || m.meter_no,
    currency: m.currency,
    tariff_per_kwh: m.tariff_per_kwh,
    balance_kwh: m.balance_kwh,
    low_credit: m.balance_kwh <= m.low_credit_kwh,
    power: m.relay_state,          // on | off | unknown
    online: m.comm_state === 'ONLINE',
    last_seen_at: m.last_seen_at,
  };
}

export function createApp({ config, repo, ingest, billing, payments, commands, logger = console }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // only the web server in front of this service, so callers can't fake their IP address

  // ---- Webhooks need the raw body for signature checks, so they come first ----
  app.post('/webhooks/paystack', express.raw({ type: '*/*', limit: '1mb' }), wrap(async (req, res) => {
    const raw = req.body.toString('utf8');
    if (!verifyPaystackSignature(raw, req.get('x-paystack-signature'), config.payments.paystackSecret)) return res.sendStatus(401);
    const evt = payments.parsePaystackEvent(JSON.parse(raw));
    if (evt) logger.info?.(`[paystack] ${evt.reference}: ${JSON.stringify(await billing.creditPayment({ ...evt, raw: JSON.parse(raw) }))}`);
    res.sendStatus(200);
  }));

  app.post('/webhooks/stripe', express.raw({ type: '*/*', limit: '1mb' }), wrap(async (req, res) => {
    const raw = req.body.toString('utf8');
    if (!verifyStripeSignature(raw, req.get('stripe-signature'), config.payments.stripeWebhookSecret)) return res.sendStatus(401);
    const evt = payments.parseStripeEvent(JSON.parse(raw));
    if (evt) logger.info?.(`[stripe] ${evt.reference}: ${JSON.stringify(await billing.creditPayment({ ...evt, raw: JSON.parse(raw) }))}`);
    res.sendStatus(200);
  }));

  app.use(express.json({ limit: '5mb' }));
  app.use(express.text({ type: ['text/csv', 'text/plain'], limit: '5mb' }));

  app.get('/health', wrap(async (req, res) => {
    try {
      await repo.ping();
      res.json({ ok: true });
    } catch (err) {
      logger.error?.(`[health] database: ${err.message}`);
      res.status(503).json({ ok: false });
    }
  }));

  // ---- Acrel data forwarding (UploadMeterRealTimeData / UploadEventData) ----
  const ingestGuard = (req, res, next) => {
    if (!config.ingest.secret || !safeEqual(req.params.secret, config.ingest.secret)) return fail(res, 404, '10000', 'Not found');
    if (config.ingest.allowedIps.length && !config.ingest.allowedIps.includes(req.ip)) return fail(res, 403, '403', 'IP not allowed');
    next();
  };
  app.post('/ingest/acrel/:secret/realtime', ingestGuard, wrap(async (req, res) => ok(res, await ingest.realtime(req.body))));
  app.post('/ingest/acrel/:secret/events', ingestGuard, wrap(async (req, res) => ok(res, await ingest.events(req.body))));

  // ---- Public API for www.enapoint.com (CORS) ----
  const pub = express.Router();
  pub.use((req, res, next) => {
    const origin = req.get('origin');
    if (origin && config.corsOrigins.includes(origin)) {
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Vary', 'Origin');
      res.set('Access-Control-Allow-Headers', 'Content-Type');
      res.set('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  pub.get('/meters/:number', wrap(async (req, res) => {
    const m = await repo.findMeter(req.params.number);
    if (!m || !m.active) return fail(res, 404, '36006', 'Meter not found');
    ok(res, publicMeterView(m));
  }));
  pub.post('/meters/:number/quote', wrap(async (req, res) => {
    const m = await repo.findMeter(req.params.number);
    if (!m || !m.active) return fail(res, 404, '36006', 'Meter not found');
    ok(res, { amount: Number(req.body.amount), currency: m.currency, kwh: quoteKwh(Number(req.body.amount), m.tariff_per_kwh) });
  }));
  pub.post('/topups', wrap(async (req, res) => {
    const { meter: number, amount, email, phone } = req.body || {};
    const m = number && (await repo.findMeter(number));
    if (!m || !m.active) return fail(res, 404, '36006', 'Meter not found');
    if (!(Number(amount) > 0)) return fail(res, 400, '10017', 'Amount must be greater than 0');
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail(res, 400, '10017', 'A valid email is needed for the receipt');
    ok(res, await payments.createTopup({ meter: m, amount, email, phone }));
  }));
  pub.get('/topups/:reference', wrap(async (req, res) => {
    const p = await repo.getPayment(req.params.reference);
    if (!p) return fail(res, 404, '10014', 'Payment not found');
    ok(res, p);
  }));
  app.use('/api/public', pub);

  // ---- Admin / operator API (header x-api-key) ----
  const admin = express.Router();
  admin.use((req, res, next) => {
    if (!config.adminApiKey || !safeEqual(req.get('x-api-key'), config.adminApiKey)) return fail(res, 401, '4001', 'Abnormal authentication information');
    next();
  });
  const meterInput = (b) => {
    const gateway_sn = String(b.gateway_sn || b.gatewaySn || '').trim();
    const meter_sn = String(b.meter_sn || b.meterSn || '').trim();
    if (!gateway_sn || !meter_sn) throw Object.assign(new Error('gateway_sn and meter_sn are required'), { status: 400 });
    const currency = String(b.currency || 'NGN').toUpperCase();
    return {
      meter_no: b.meter_no || `${gateway_sn}_${meter_sn}`,
      gateway_sn, meter_sn,
      display_number: b.display_number || null,
      station_id: b.station_id ? Number(b.station_id) : null,
      customer_id: b.customer_id ? Number(b.customer_id) : null,
      parent_meter_id: b.parent_meter_id ? Number(b.parent_meter_id) : null,
      currency,
      tariff_per_kwh: Number(b.tariff_per_kwh || config.billing.defaultTariff[currency]),
      low_credit_kwh: Number(b.low_credit_kwh || config.billing.lowCreditKwh),
    };
  };
  // Gateways: transport "mqtt" (connects to the enapoint.com broker) or "acrel_http" (via Acrel's cloud).
  // For MQTT a password is generated and returned once; store it in the gateway's config.
  admin.post('/gateways', wrap(async (req, res) => {
    const gateway_sn = String(req.body.gateway_sn || '').trim();
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(gateway_sn)) return fail(res, 400, '10017', 'gateway_sn: 1-64 letters, digits, _ . -');
    const transport = req.body.transport === 'acrel_http' ? 'acrel_http' : 'mqtt';
    const password = transport === 'mqtt' && (req.body.rotate_password || !(await repo.getGateway(gateway_sn))?.password_hash)
      ? crypto.randomBytes(18).toString('base64url') : null;
    const gw = await repo.upsertGateway({ gateway_sn, station_id: req.body.station_id ? Number(req.body.station_id) : null,
      transport, password_hash: password ? hashPassword(password) : null });
    ok(res, { ...gw, ...(password ? { mqtt_username: gateway_sn, mqtt_password: password } : {}) });
  }));
  admin.get('/gateways/:sn', wrap(async (req, res) => {
    const gw = await repo.getGateway(req.params.sn);
    if (!gw) return fail(res, 404, '4903', 'Gateway does not exist');
    const { password_hash, ...rest } = gw;
    ok(res, rest);
  }));
  admin.post('/stations', wrap(async (req, res) => ok(res, await repo.createStation(req.body))));
  admin.get('/stations/:id/report', wrap(async (req, res) => {
    const to = req.query.to ? new Date(req.query.to) : new Date();
    const from = req.query.from ? new Date(req.query.from) : new Date(to.getTime() - 30 * 864e5);
    ok(res, { station_id: Number(req.params.id), from, to, ...(await repo.stationReport(Number(req.params.id), from, to)) });
  }));
  admin.post('/meters', wrap(async (req, res) => ok(res, await repo.createMeter(meterInput(req.body)))));
  admin.post('/meters/bulk', wrap(async (req, res) => {
    const rows = typeof req.body === 'string' ? parseCsv(req.body) : req.body.meters || [];
    const done = [];
    const errors = [];
    for (const [i, row] of rows.entries()) {
      try { done.push((await repo.createMeter(meterInput(row))).meter_no); } catch (err) { errors.push({ row: i + 2, error: err.message }); }
    }
    ok(res, { registered: done.length, errors });
  }));
  const loadMeter = async (req, res) => {
    const m = await repo.findMeter(req.params.number);
    if (!m) fail(res, 404, '36006', 'Meter not found');
    return m;
  };
  admin.get('/meters/:number', wrap(async (req, res) => {
    const m = await loadMeter(req, res); if (!m) return;
    ok(res, { ...m, ledger: await repo.listLedger(m.id, 50) });
  }));
  admin.get('/meters/:number/readings', wrap(async (req, res) => {
    const m = await loadMeter(req, res); if (!m) return;
    const to = req.query.to ? new Date(req.query.to) : new Date();
    const from = req.query.from ? new Date(req.query.from) : new Date(to.getTime() - 864e5);
    ok(res, await repo.listReadings(m.id, from, to, Math.min(Number(req.query.limit) || 500, 5000)));
  }));
  admin.get('/meters/:number/events', wrap(async (req, res) => {
    const m = await loadMeter(req, res); if (!m) return;
    ok(res, await repo.listEvents(m.id, 200));
  }));
  admin.post('/meters/:number/control', wrap(async (req, res) => {
    const m = await loadMeter(req, res); if (!m) return;
    const action = String(req.body.action || '').toLowerCase();
    if (action === 'refresh') {
      const id = await repo.insertCommand({ meter_id: m.id, method: 'REFRESH', value: {}, reason: 'manual:refresh' });
      try {
        const out = await commands.refresh(m, id);
        await repo.updateCommand(id, { status: out.status, transport: out.transport });
        return ok(res, out);
      } catch (err) {
        await repo.updateCommand(id, { status: 'failed', error_code: err.code ?? null, error_msg: err.message });
        return fail(res, 502, err.code || '10023', err.message);
      }
    }
    if (action !== 'on' && action !== 'off') return fail(res, 400, '10017', 'action must be on, off or refresh');
    const out = await billing.setRelay(m, action === 'on', 'manual');
    return out.ok ? ok(res, out) : fail(res, 502, '10023', out.error);
  }));
  // www.enapoint.com sells units: it asks "ready" before taking a payment and posts "credit" after one.
  admin.get('/meters/:number/ready', wrap(async (req, res) => {
    const m = await loadMeter(req, res); if (!m) return;
    const reason = await commands.notReady(m);
    ok(res, { ready: !reason, reason });
  }));
  admin.post('/meters/:number/credit', wrap(async (req, res) => {
    const m = await loadMeter(req, res); if (!m) return;
    const { reference, amount, currency } = req.body || {};
    const kwh = Number(req.body?.kwh);
    if (!/^[A-Za-z0-9-]{6,64}$/.test(reference || '')) return fail(res, 400, '10017', 'reference is required');
    if (!(kwh > 0) || kwh > 100000) return fail(res, 400, '10017', 'kwh must be greater than 0');
    const out = await billing.creditOrder(m.id, { reference, kwh, amount: Number(amount) || null, currency: currency || null });
    if (out.status === 'reference_conflict') return fail(res, 409, '10003', 'This reference was already used for a different top-up');
    ok(res, { status: out.status, balance_kwh: out.meter.balance_kwh, applied: out.applied, relay: out.relay });
  }));
  admin.post('/meters/:number/adjust', wrap(async (req, res) => {
    const m = await loadMeter(req, res); if (!m) return;
    if (!Number.isFinite(Number(req.body.kwh)) || !req.body.note) return fail(res, 400, '10017', 'kwh and note are required');
    ok(res, await billing.adjust(m.id, Number(req.body.kwh), String(req.body.note)));
  }));
  app.use('/api/admin', admin);

  app.use('/widget', express.static(new URL('../public', import.meta.url).pathname, { maxAge: '1h' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.code === '23505') return fail(res, 409, '10003', `Already registered: ${err.detail || 'duplicate value'}`);
    const status = err.status || (err instanceof SyntaxError ? 400 : 500);
    if (status >= 500) logger.error?.(err);
    fail(res, status, status === 400 ? '10025' : '10999', status === 400 ? err.message : 'Unknown exception');
  });
  return app;
}
