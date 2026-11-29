// Shared handling for Acrel data arriving by HTTP or MQTT.
import { normalizeReading, normalizeEvent, asArray } from '../acrel/normalize.js';

export class IngestService {
  constructor({ repo, billing, timeOffset, logger = console }) {
    this.repo = repo;
    this.billing = billing;
    this.offset = timeOffset;
    this.log = logger;
  }

  /** UploadMeterRealTimeData: an array of MeterRealTimeData. */
  async realtime(body) {
    const items = asArray(body);
    const results = { received: items.length, ok: 0, duplicate: 0, unregistered: 0, errors: 0 };
    for (const raw of items) {
      try {
        const out = await this.billing.processReading(normalizeReading(raw, this.offset));
        results[out.status === 'ok' ? 'ok' : out.status] += 1;
        if (out.status === 'unregistered') this.log.warn?.(`[ingest] reading for unregistered meter ${raw.meterNo ?? raw.meterSn}`);
      } catch (err) {
        results.errors += 1;
        this.log.error?.(`[ingest] bad reading: ${err.message}`);
      }
    }
    return results;
  }

  /** UploadEventData: one EventData with a list of EventInfo. */
  async events(body) {
    const items = asArray(body).flatMap((e) => normalizeEvent(e, this.offset));
    for (const e of items) {
      const meter = e.meterNo ? await this.repo.findMeter(e.meterNo) : null;
      await this.repo.insertEvent({
        meter_id: meter?.id ?? null, gateway_sn: e.gatewaySn, meter_sn: e.meterSn, ts: e.ts,
        code: e.code, level: e.level, message_en: e.messageEn, raw: e.raw,
      });
    }
    return { received: items.length };
  }
}
