// Routes meter commands to the right transport:
//   mqtt        -> the gateway's own MQTT connection to enapoint.com (topic ena/v1/<gatewaySn>/cmd)
//   acrel_http  -> Acrel IoT EMS remote control (/entry/home/control)
// Command bodies use the Control object from the Acrel document (gatewaySn, meterSn, method, value),
// plus an "id" on MQTT so the gateway's acknowledgement can be matched.

export class CommandError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** Appendix 2 relay commands. */
export function relayCommand(switchMethod, on) {
  return switchMethod === 'SWITCH'
    ? { method: 'SWITCH', value: { Switch: on ? '1' : '0' } }
    : { method: 'FORCESWITCH', value: { ForceSwitch: on ? 1 : 0 } };
}

export class CommandRouter {
  constructor({ repo, acrel, switchMethod = 'FORCESWITCH', defaultTransport = 'acrel_http', ackTimeoutMs = 20000, logger = console }) {
    this.repo = repo;
    this.acrel = acrel;
    this.switchMethod = switchMethod;
    this.defaultTransport = defaultTransport;
    this.ackTimeoutMs = ackTimeoutMs;
    this.log = logger;
    this.publish = null; // set by the MQTT broker: (gatewaySn, payload) => Promise
    this.pending = new Map(); // command id -> { resolve, timer }
  }

  attachBroker(publish) { this.publish = publish; }

  async transportFor(gatewaySn) {
    const gw = await this.repo.getGateway(gatewaySn);
    return gw?.transport || this.defaultTransport;
  }

  /**
   * Why prepaid credit can't be enforced on this meter yet, or '' when it can: units may
   * only be sold once the meter reports its energy and its relay can be switched.
   */
  async notReady(meter) {
    if (!meter.active) return 'inactive';
    if (meter.last_epi === null || meter.last_epi === undefined) return 'no_energy_reading';
    const gw = await this.repo.getGateway(meter.gateway_sn);
    const transport = gw?.transport || this.defaultTransport;
    if (transport === 'acrel_http') return this.acrel?.enabled ? '' : 'relay_control_off';
    if (!gw || !this.publish) return 'gateway_not_connected';
    return '';
  }

  /**
   * Send one command. Resolves { status: 'acked' | 'sent' | 'dry_run', transport }.
   * 'sent' means published over MQTT but not acknowledged within the timeout; a late ack updates the record.
   * Rejects with CommandError when the gateway or Acrel reports a failure.
   */
  async send(meter, { method, value }, commandId) {
    const transport = await this.transportFor(meter.gateway_sn);
    if (transport === 'acrel_http') {
      const res = await this.acrel.control(meter.gateway_sn, meter.meter_sn, method, value);
      return { status: res?.dryRun ? 'dry_run' : 'sent', transport };
    }
    if (!this.publish) throw new CommandError('2052', 'Device not connected to MQTT server (broker not running)');
    const ack = new Promise((resolve) => {
      const timer = setTimeout(() => { this.pending.delete(String(commandId)); resolve(null); }, this.ackTimeoutMs);
      this.pending.set(String(commandId), { resolve, timer });
    });
    await this.publish(meter.gateway_sn, { id: String(commandId), gatewaySn: meter.gateway_sn, meterSn: meter.meter_sn, method, value });
    const reply = await ack;
    if (!reply) return { status: 'sent', transport };
    if (String(reply.success) !== '1') throw new CommandError(reply.errorCode || 'DEVICE_FAILED', reply.errorMsg || 'The device execution result is failure');
    return { status: 'acked', transport };
  }

  setRelay(meter, on, commandId) {
    return this.send(meter, relayCommand(this.switchMethod, on), commandId);
  }

  refresh(meter, commandId) {
    return this.send(meter, { method: 'REFRESH', value: {} }, commandId);
  }

  /** Called by the broker for every message on ena/v1/<gatewaySn>/ack. */
  async handleAck(gatewaySn, ack) {
    const id = ack?.id != null ? String(ack.id) : null;
    if (!id) return;
    const waiting = this.pending.get(id);
    if (waiting) {
      clearTimeout(waiting.timer);
      this.pending.delete(id);
      waiting.resolve(ack);
      return;
    }
    // Acks for messages that are not stored commands (e.g. ANNOUNCE "pay-…" ids) are not recorded.
    if (!/^\d+$/.test(id)) return;
    // Late ack, after the sender stopped waiting: record the outcome.
    const ok = String(ack.success) === '1';
    await this.repo.updateCommand(Number(id), ok
      ? { status: 'acked' }
      : { status: 'failed', error_code: ack.errorCode || 'DEVICE_FAILED', error_msg: ack.errorMsg || 'late failure ack' });
    this.log.info?.(`[commands] late ack from ${gatewaySn} for command ${id}: ${ok ? 'ok' : ack.errorCode}`);
  }
}
