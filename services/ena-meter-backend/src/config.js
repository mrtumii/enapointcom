import 'dotenv/config';

const env = process.env;
const bool = (v, d = false) => (v === undefined || v === '' ? d : /^(1|true|yes)$/i.test(v));
const num = (v, d) => (v === undefined || v === '' ? d : Number(v));
const list = (v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);

export const config = {
  port: num(env.PORT, 8080),
  publicBaseUrl: env.PUBLIC_BASE_URL || 'http://localhost:8080',
  corsOrigins: list(env.CORS_ORIGINS),
  adminApiKey: env.ADMIN_API_KEY || '',
  databaseUrl: env.DATABASE_URL,

  ingest: {
    secret: env.INGEST_SECRET || '',
    allowedIps: list(env.INGEST_ALLOWED_IPS),
    timeOffset: env.ACREL_TIME_OFFSET || '+00:00',
  },

  mqtt: {
    enabled: bool(env.MQTT_ENABLED),
    url: env.MQTT_URL,
    username: env.MQTT_USERNAME,
    password: env.MQTT_PASSWORD,
    topicRealtime: env.MQTT_TOPIC_REALTIME || 'acrel/realtime',
    topicEvents: env.MQTT_TOPIC_EVENTS || 'acrel/events',
  },

  // Built-in enapoint.com MQTT broker (gateways and Acrel EMS connect to it)
  broker: {
    enabled: bool(env.MQTT_BROKER_ENABLED, true),
    host: env.MQTT_BROKER_HOST || '0.0.0.0',
    port: num(env.MQTT_BROKER_PORT, 0),      // plain TCP: 0 = off. Use only on a private network.
    tlsPort: num(env.MQTTS_PORT, 8883),
    tlsKeyFile: env.MQTT_TLS_KEY_FILE,
    tlsCertFile: env.MQTT_TLS_CERT_FILE,
    acrelUsername: env.ACREL_MQTT_USERNAME || 'acrel',
    acrelPassword: env.ACREL_MQTT_PASSWORD || '',
    // Login www.enapoint.com (Netlify) uses to publish "payment received" ANNOUNCE
    // messages to soundbox gateways. Off unless both are set.
    notifierUsername: env.NOTIFIER_MQTT_USERNAME || '',
    notifierPassword: env.NOTIFIER_MQTT_PASSWORD || '',
    topicRealtime: env.MQTT_TOPIC_REALTIME || 'acrel/realtime',
    topicEvents: env.MQTT_TOPIC_EVENTS || 'acrel/events',
  },

  commands: {
    defaultTransport: env.DEFAULT_COMMAND_TRANSPORT === 'mqtt' ? 'mqtt' : 'acrel_http',
    ackTimeoutMs: num(env.COMMAND_ACK_TIMEOUT_MS, 20000),
  },

  acrel: {
    baseUrl: (env.ACREL_BASE_URL || '').replace(/\/+$/, ''),
    loginName: env.ACREL_LOGIN_NAME || '',
    password: env.ACREL_PASSWORD || '',
    aesKey: env.ACREL_AES_KEY || '1234567890123456',
    aesIv: env.ACREL_AES_IV || '1234567890123456',
    switchMethod: (env.ACREL_SWITCH_METHOD || 'FORCESWITCH').toUpperCase(),
    controlEnabled: bool(env.ACREL_CONTROL_ENABLED),
  },

  billing: {
    defaultTariff: { NGN: num(env.DEFAULT_TARIFF_NGN, 300), USD: num(env.DEFAULT_TARIFF_USD, 0.3) },
    lowCreditKwh: num(env.DEFAULT_LOW_CREDIT_KWH, 5),
  },

  payments: {
    paystackSecret: env.PAYSTACK_SECRET_KEY || '',
    stripeSecret: env.STRIPE_SECRET_KEY || '',
    stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET || '',
    callbackUrl: env.PAYMENT_CALLBACK_URL || '',
  },
};
