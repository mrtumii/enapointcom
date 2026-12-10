# enapoint.com MQTT protocol for prepaid meters

Version 1. This is the protocol every Enapoint prepaid meter, gateway and partner platform uses to talk to www.enapoint.com.

The message bodies are the ones in the *Acrel IoT EMS Data Forwarding Document*: `MeterRealTimeData`, `EventData` and the `Control` object. As a result, Acrel EMS forwarding, Acrel gateways and our own Modbus-TCP bridge all speak the same language.

```
 Meters ── Modbus-TCP ──► ena-edge bridge ─┐
 (RS485 meters behind a Modbus-TCP         │  MQTT 3.1.1 over TLS, port 8883
  converter work the same way)             ├──────────────────────────────► mqtt.enapoint.com
 Acrel gateway with MQTT ──────────────────┤                                  (built-in broker)
 Acrel IoT EMS cloud forwarding ───────────┘                                        │
                                                                                    ▼
                                                     billing · relay control · www.enapoint.com
```

## 1. Connection

| Setting | Value |
| --- | --- |
| Host | `mqtt.enapoint.com` |
| Port | `8883` (MQTT over TLS). Plain `1883` is only for a private network or VPN. |
| Protocol | MQTT 3.1.1 (5.0 clients connect too) |
| Username | The gateway serial number (`gatewaySn`) |
| Password | Issued once by `POST /api/admin/gateways` |
| Client ID | Any unique value; `ena-edge-<gatewaySn>` is recommended |
| Clean session | `false`, so commands queued while the gateway is offline are delivered on reconnect |
| Keep-alive | 60 s |
| QoS | 1 for everything |
| Will | Topic `ena/v1/<gatewaySn>/status`, payload `{"state":"OFFLINE"}`, QoS 1, retained |

To register a gateway and get its password (it is shown only once; resend `"rotate_password": true` to issue a new one):

```bash
curl -X POST https://api.enapoint.com/api/admin/gateways \
  -H "x-api-key: $ADMIN_API_KEY" -H "Content-Type: application/json" \
  -d '{"gateway_sn":"ENA-GW-APO-001","station_id":1,"transport":"mqtt"}'
```

`gatewaySn` may contain 1 to 64 letters, digits, `_`, `.` and `-`.

## 2. Topics

| Topic | Direction | Body | Retained |
| --- | --- | --- | --- |
| `ena/v1/<gatewaySn>/telemetry` | gateway → enapoint | `Array<MeterRealTimeData>` | no |
| `ena/v1/<gatewaySn>/events` | gateway → enapoint | `EventData` | no |
| `ena/v1/<gatewaySn>/status` | gateway → enapoint | `{"state":"ONLINE"\|"OFFLINE"}` | yes |
| `ena/v1/<gatewaySn>/ack` | gateway → enapoint | `Ack` | no |
| `ena/v1/<gatewaySn>/cmd` | enapoint → gateway | `Command` | no |

Each gateway may publish only to its own four upward topics and subscribe only to its own `cmd` topic. The broker drops any reading whose `gatewaySn` is not the logged-in gateway's, so one site cannot bill another site's meters.

**Acrel IoT EMS cloud forwarding** logs in with its own account (`ACREL_MQTT_USERNAME`) and publishes the document's payloads unchanged to `acrel/realtime` and `acrel/events`. Those topic names are set in `.env`; agree them with Acrel.

## 3. Messages

### MeterRealTimeData (telemetry)

```json
[
  {
    "gatewaySn": "ENA-GW-APO-001",
    "meterSn": "1",
    "meterNo": "ENA-GW-APO-001_1",
    "state": "ONLINE",
    "source": "REALTIME",
    "createTime": "2027-01-15T09:30:00.000Z",
    "EPI": 1520.37,
    "Ua": 230.1, "Ia": 4.12, "P": 0.94, "PF": 0.98, "Fr": 50.0,
    "SwitchSta": 0
  }
]
```

- `meterNo` is always `<gatewaySn>_<meterSn>`, and is the meter's key on enapoint.com.
- `createTime` is ISO 8601 with a time zone. The document's `"2022-07-08 16:55:00"` form is also accepted; its zone comes from `ACREL_TIME_OFFSET`.
- `EPI` (positive total active energy, kWh) is **required for billing**. Send the register as it stands, never a difference.
- `SwitchSta`: 0 means the relay is on, 1 means off (Appendix 1).
- Any other field name from Appendix 1 (`Ub`, `Uc`, `Ib`, `Ic`, `Q`, `S`, `EPE`, `Temp`, `Balance` …) is stored as it is sent.
- A meter that does not answer is sent with `"state":"OFFLINE"` and no measured values.
- `source: "HISTORY"` readings are stored, and billed only if they are newer than the last billed reading.
- Delivery is at least once. A repeated reading (same `meterNo`, `createTime` and `source`) is ignored.

### EventData (events)

This is the document's format:

```json
{ "createTime": "2027-01-15T09:31:00Z", "gatewaySn": "ENA-GW-APO-001", "meterSn": "1",
  "list": [ { "code": "UHIGH1", "level": "1", "message": { "en_US": "Overvoltage warning" },
              "origInfo": { "settingValue": "250.0", "currentValue": "262.4" } } ] }
```

### Command (cmd)

This is the document's `Control` object plus an `id`:

```json
{ "id": "1842", "gatewaySn": "ENA-GW-APO-001", "meterSn": "1", "method": "FORCESWITCH", "value": { "ForceSwitch": 0 } }
```

| `method` | `value` | Effect |
| --- | --- | --- |
| `FORCESWITCH` | `{"ForceSwitch": 1}` / `{"ForceSwitch": 0}` | Close relay (power on) / open relay (power off) |
| `SWITCH` | `{"Switch": "1"}` / `{"Switch": "0"}` | Same, for intelligent micro-break models |
| `REFRESH` | `{}` | Read the meter now and publish telemetry |
| `ANNOUNCE` | `{"text": "Payment received. 5,000 naira for meter 4512889023.", "kind", "amount", "currency", "amountMinor", "meter", "product", "quantity", "reference"}` | Soundbox gateways speak `text`. `meterSn` is `""`. Gateways without a speaker ack with `SOUNDBOX_NOT_CONFIGURED`. |

`ANNOUNCE` is sent by www.enapoint.com for every paid Stripe order (shop purchase or meter top-up). Its `id` is `pay-<n>`; delivery is at least once, so a gateway must say each `id` only once. It is published by the broker's **notifier** login (`NOTIFIER_MQTT_USERNAME`), which may publish only `ANNOUNCE` messages to `cmd` topics and cannot subscribe to anything.

Which relay method enapoint.com sends is set by `ACREL_SWITCH_METHOD`.

### Ack

Publish exactly one ack for every command, after doing it. The envelope is the same as the Acrel remote-control reply:

```json
{ "id": "1842", "success": "1", "errorCode": "", "errorMsg": "", "data": { "meterSn": "1", "relay": "off" } }
```

On failure, set `"success": "0"` and use the Acrel error codes where one fits:

| errorCode | Meaning |
| --- | --- |
| `36006` | Device does not exist (unknown `meterSn` on this gateway) |
| `4903` | Gateway does not exist (`gatewaySn` mismatch) |
| `4904` | Meter or gateway offline |
| `4706` | The device execution result is failure (the Modbus write failed) |
| `10015` | Invalid interface (unknown `method`) |
| `RELAY_NOT_MAPPED` | ena-edge only: the relay register is missing from the register map |
| `SOUNDBOX_NOT_CONFIGURED` / `SOUNDBOX_FAILED` | ena-edge only: `ANNOUNCE` received, but no speaker is configured or playback failed |

enapoint.com waits `COMMAND_ACK_TIMEOUT_MS` (20 s by default). If no ack arrives in time, the command is recorded as `sent`; an ack that arrives later updates it to `acked` or `failed`. After a relay change, the gateway should publish fresh telemetry so `SwitchSta` shows the new state.

## 4. Prepaid behaviour

enapoint.com keeps each meter's balance in kWh:

1. A paid top-up adds `amount ÷ tariff`.
2. Each new `EPI` reading deducts the rise since the last one.
3. At zero, enapoint.com sends `FORCESWITCH 0`.
4. The next top-up sends `FORCESWITCH 1`.
5. A meter switched off by staff stays off until staff switch it back on.

A gateway does not need to know about money. It reports energy and carries out relay commands.

## 5. Choosing a path per gateway

| Gateway `transport` | Data arrives by | Commands go by |
| --- | --- | --- |
| `mqtt` | This protocol | `ena/v1/<gw>/cmd` over MQTT |
| `acrel_http` | Acrel EMS forwarding (HTTP or MQTT) | Acrel remote control, `/entry/home/control` |

Gateways that are not registered use `DEFAULT_COMMAND_TRANSPORT`.

## 6. Operating notes

- The built-in broker keeps queued messages in memory, so a backend restart drops commands queued for offline gateways. The next reading re-issues a cut-off because the balance is still at zero. For more than one backend instance, or to keep queues across restarts, move to EMQX or Mosquitto, or use Aedes with Redis persistence. The topics and messages stay the same.
- Use a real TLS certificate for `mqtt.enapoint.com`, for example from Let's Encrypt, and point `MQTT_TLS_KEY_FILE` and `MQTT_TLS_CERT_FILE` at it.
- Issue a new password per gateway, and rotate it if a gateway is lost or stolen.
