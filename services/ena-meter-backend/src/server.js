import { config } from './config.js';
import { PgRepo } from './db/repo.js';
import { AcrelClient } from './acrel/client.js';
import { BillingService } from './services/billing.js';
import { PaymentService } from './services/payments.js';
import { IngestService } from './services/ingest.js';
import { startMqtt } from './ingest/mqtt.js';
import { startBroker } from './mqtt/broker.js';
import { CommandRouter } from './services/commands.js';
import { createApp } from './app.js';

if (!config.databaseUrl) throw new Error('DATABASE_URL is not set');
if (!config.ingest.secret) console.warn('INGEST_SECRET is not set: Acrel ingest endpoints are disabled');

const repo = new PgRepo(config.databaseUrl);
const acrel = new AcrelClient({ ...config.acrel, enabled: config.acrel.controlEnabled });
const commands = new CommandRouter({ repo, acrel, switchMethod: config.acrel.switchMethod, ...config.commands });
const billing = new BillingService({ repo, commands });
const payments = new PaymentService({ repo, config });
const ingest = new IngestService({ repo, billing, timeOffset: config.ingest.timeOffset });

const app = createApp({ config, repo, ingest, billing, payments, commands });
const server = app.listen(config.port, () => console.log(`ENA meter backend listening on :${config.port}`));
// External-broker mode (subscribe to a broker run elsewhere) and the built-in broker are alternatives.
const mqttClient = config.mqtt.enabled ? startMqtt({ cfg: config.mqtt, ingest }) : null;
const broker = config.broker.enabled ? await startBroker({ cfg: config.broker, repo, ingest, commands }) : null;

const shutdown = () => {
  server.close();
  mqttClient?.end();
  broker?.close();
  repo.close().finally(() => process.exit(0));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
