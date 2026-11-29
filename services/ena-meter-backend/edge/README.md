# ena-edge: Modbus-TCP meters to enapoint.com over MQTT

ena-edge runs on a small computer at the site, such as a Raspberry Pi, an industrial PC or a router that runs Node. It reads each meter over Modbus-TCP and publishes the readings to `mqtt.enapoint.com`. It also switches a meter's relay when enapoint.com tells it to, for example at zero credit or after a top-up. The messages follow [docs/MQTT-PROTOCOL.md](../docs/MQTT-PROTOCOL.md).

RS485 (Modbus-RTU) meters work through any RS485-to-Modbus-TCP converter. List each meter with the converter's IP address and the meter's own unit ID.

## Set up a site

1. **Register the gateway** on enapoint.com (`POST /api/admin/gateways`) and copy the `mqtt_password` it returns.
2. **Register each meter** with `gateway_sn` set to this gateway and `meter_sn` set to the `meterSn` you use in `config.json`.
3. **Fill in the register map.** Copy `register-maps/acrel-meter.template.json` for your meter model. Then fill each `address`, `type`, `scale` and the `relay` values from that model's **Acrel Modbus communication manual**.
   - The Acrel IoT EMS document does not contain these addresses.
   - `EPI` is required; ena-edge will not start without it.
   - Leave unknown fields as `null` and they are skipped.
4. **Write `config.json`** from `config.example.json`.
5. **Install and run:**

```bash
sudo mkdir -p /opt/ena-edge /etc/ena-edge
sudo cp -r bridge.js codec.js ena-edge.js package.json register-maps /opt/ena-edge/
sudo cp config.json /etc/ena-edge/config.json     # adjust model paths to /opt/ena-edge/register-maps/...
cd /opt/ena-edge && sudo npm install --omit=dev
sudo cp ena-edge.service /etc/systemd/system/ && sudo systemctl enable --now ena-edge
journalctl -u ena-edge -f
```

## Commission each meter

1. Check that the gateway shows `online: true` in `GET /api/admin/gateways/<gatewaySn>`.
2. Send `POST /api/admin/meters/<number>/control {"action":"refresh"}`. It should return `acked`, and the readings should match your clamp meter.
3. Send `{"action":"off"}`, then `{"action":"on"}`, and check that the load really drops and comes back. Commands to MQTT gateways are always live: `ACREL_CONTROL_ENABLED` only affects meters reached through Acrel's cloud. So register a gateway with `"transport":"mqtt"` only once its register map is checked.

## What it does

- Polls every `pollSeconds` (60 by default) and publishes one telemetry message for all meters. A meter that does not answer is reported `OFFLINE`, never as a partial reading.
- Shares one TCP connection per converter and sends requests one at a time, which Modbus requires.
- Carries out `FORCESWITCH`, `SWITCH` and `REFRESH`. It publishes an ack for each, then fresh telemetry.
- Keeps its MQTT session across reconnects and sets a Will, so enapoint.com sees the site go offline.
