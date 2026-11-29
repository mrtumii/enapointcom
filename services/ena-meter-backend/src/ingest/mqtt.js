// MQTT method (document 1.1.2 and 1.2.2): Enapoint provides the broker,
// Acrel publishes with QoS 1, and this subscriber feeds the same IngestService.
import mqtt from 'mqtt';

export function startMqtt({ cfg, ingest, logger = console }) {
  const client = mqtt.connect(cfg.url, {
    username: cfg.username,
    password: cfg.password,
    clientId: `ena-ingest-${process.pid}`,
    clean: false, // keep the QoS 1 session so messages queued while we restart are delivered
    reconnectPeriod: 5000,
  });
  client.on('connect', () => {
    logger.info?.(`[mqtt] connected to ${cfg.url}`);
    client.subscribe([cfg.topicRealtime, cfg.topicEvents], { qos: 1 }, (err) => {
      if (err) logger.error?.(`[mqtt] subscribe failed: ${err.message}`);
    });
  });
  client.on('message', async (topic, payload) => {
    try {
      const body = JSON.parse(payload.toString('utf8'));
      if (topic === cfg.topicEvents) await ingest.events(body);
      else await ingest.realtime(body);
    } catch (err) {
      logger.error?.(`[mqtt] message on ${topic} failed: ${err.message}`);
    }
  });
  client.on('error', (err) => logger.error?.(`[mqtt] ${err.message}`));
  return client;
}
