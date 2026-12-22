# Enapoint × Acrel meter integration

> **MQTT is enapoint.com's supported protocol for prepaid meters.** Gateways and Modbus-TCP meters (through the `ena-edge` bridge) connect to the built-in broker at `mqtt.enapoint.com:8883`. See [MQTT-PROTOCOL.md](MQTT-PROTOCOL.md) for the protocol and [../edge/README.md](../edge/README.md) for the bridge. This document covers the Acrel IoT EMS cloud path, which feeds the same billing.

The meters are built by Acrel, our OEM. Acrel's IoT EMS platform forwards meter data to Enapoint and accepts remote-control commands from us. Everything customers see is on www.enapoint.com. This document covers both directions and the API that enapoint.com calls.

Source: *Acrel IoT EMS Data Forwarding Document* (2025-02-11).

```
 Acrel meters ──► Acrel gateway ──► Acrel IoT EMS
                                       │  ▲
       (1) UploadMeterRealTimeData      │  │ (3) RemoteControl
       (2) UploadEventData              ▼  │     /auth_user/login + /entry/home/control
                              ┌──────────────────────────┐
                              │  ena-meter-backend        │
                              │  ingest ─ billing ─ relay │──► PostgreSQL
                              │  payments (Paystack/Stripe)│
                              └────────────┬─────────────┘
                                           │ /api/public (CORS)
                                           ▼
                                  www.enapoint.com  (top-up widget, meter page, app)
```

## 1. What to send Acrel

Acrel needs one of these two ways to deliver data to us. HTTP is simpler. Use MQTT if Acrel prefers it or the volume is high.

**HTTP method (document 1.1.1 and 1.2.1).** Acrel POSTs JSON to addresses we provide:

| Data | URL to give Acrel |
| --- | --- |
| Real-time and historical readings | `https://api.enapoint.com/ingest/acrel/<INGEST_SECRET>/realtime` |
| Alarm events | `https://api.enapoint.com/ingest/acrel/<INGEST_SECRET>/events` |

`<INGEST_SECRET>` is a long random string from `.env`. Also ask Acrel for their sending IP addresses and put them in `INGEST_ALLOWED_IPS`.

**MQTT method (document 1.1.2 and 1.2.2).** The broker is built into this backend. Give Acrel `ip: mqtt.enapoint.com`, `port: 8883` (TLS), and the username and password in `ACREL_MQTT_USERNAME` / `ACREL_MQTT_PASSWORD`. Acrel publishes with QoS 1. Agree two topic names with Acrel, because the document does not name any, and set them in `MQTT_TOPIC_REALTIME` and `MQTT_TOPIC_EVENTS` (defaults `acrel/realtime`, `acrel/events`).

**Remote control (document 1.3).** Acrel gives us:

- the interface prefix, for example `https://IP:PORT/basic/prepayment` → `ACREL_BASE_URL`
- the login form field is `params` on iot.acrel-eem.com, although the document calls it `parameters`; both are sent
- a login name and password → `ACREL_LOGIN_NAME`, `ACREL_PASSWORD`
- the AES key and offset (IV) if they are not the document's sample `1234567890123456` → `ACREL_AES_KEY`, `ACREL_AES_IV`

## 2. Questions to settle with Acrel

1. **Credit on the meter.** The document has no recharge or top-up method, so we keep the balance on our platform (section 4). `SaleMoney` appears only as a reading field, with no unit. Ask Acrel to put the meters in a mode where only our relay commands cut the power; otherwise a meter with its own prepaid credit at zero could switch off a customer we have credited.
2. **Time zone of `createTime`.** It is sent without a zone (`2022-07-08 16:55:00`). Confirm the zone and set `ACREL_TIME_OFFSET`.
3. **Which relay method our meter models use:** `FORCESWITCH` (commercial prepaid) or `SWITCH` (intelligent micro-break) → `ACREL_SWITCH_METHOD`. Also confirm that `ForceSwitch: 1` closes the relay (power on) and `0` opens it.
4. **Which fields each model sends.** We bill from `EPI` (positive total active energy, kWh) and read `SwitchSta` (0 on, 1 off) when present.
5. **The receiver's expected reply.** We answer `200` with `{"success":"1","errorCode":"","errorMsg":"","data":{…}}`. Confirm Acrel does not need anything else, and how often it retries.
6. **MQTT topic names**, if MQTT is used.
7. **The Modbus register map for each meter model** we buy: addresses, data types, scaling and word order for voltage, current, power and the EPI energy register, plus the relay control register and its on/off values. Ask whether a password or unlock write is needed first. The `ena-edge` bridge needs this to read meters over Modbus-TCP, and it is not in the EMS document.

## 3. Data we receive

**MeterRealTimeData** arrives as an array. The fields we use:

| Field | Meaning | Use |
| --- | --- | --- |
| `meterNo` | Unique meter number, `<gatewaySn>_<meterSn>` | Primary key `meters.meter_no` |
| `gatewaySn`, `meterSn` | Gateway ID and meter address | Needed for every control command |
| `state` | `ONLINE` or `OFFLINE` | Shown to customers |
| `source` | `REALTIME` or `HISTORY` | History is stored; it is billed only if newer than the last billed read |
| `createTime` / `CreateTime` | Reading time (both spellings handled) | Reading timestamp |
| `EPI` | Positive total active energy (kWh register) | **Billing** |
| `P`, `Ua…Uc`, `Ia…Ic`, `PF`, `Fr` … | Power, voltage, current, power factor, frequency | Stored in `readings.data` for dashboards |
| `SwitchSta` | 0 on, 1 off | Relay status |

Every other field in Appendix 1 is kept in `readings.data` (JSONB), so new fields need no code change.

**EventData** (alarms such as `UHIGH1` overvoltage) is stored in `events` with its code, level and English message.

## 4. Prepaid billing on the platform

1. Each meter has a `tariff_per_kwh` and a `balance_kwh`.
2. A paid top-up adds `amount ÷ tariff` kWh. Payment references make it idempotent: a webhook retried ten times credits once.
3. Each new reading deducts the rise in `EPI` since the last billed reading. The first reading only sets the baseline. A register that goes backwards (a reset or a swapped meter) or jumps by more than 2,000 kWh is logged as an adjustment and not billed.
4. At a balance of 0 or less, the backend opens the relay through Acrel. When a top-up brings the balance above 0, it closes it again. A meter switched off by staff is **not** reconnected automatically.
5. When a balance first crosses the low-credit level (`low_credit_kwh`), a notifier hook fires, ready to connect to SMS or WhatsApp.
6. Every change is a row in `ledger`, so the balance can always be rebuilt and audited.

Set `ACREL_CONTROL_ENABLED=false` while testing: commands are recorded as `dry_run` and nothing is switched.

## 5. API for www.enapoint.com

All replies use Acrel's envelope: `{"success":"1"|"0","errorCode":"","errorMsg":"","data":…}`. Browser calls are allowed from the origins in `CORS_ORIGINS`.

| Method and path | Body | Returns |
| --- | --- | --- |
| `GET /api/public/meters/:number` | | Balance (kWh), tariff, currency, power on/off, online, last seen |
| `POST /api/public/meters/:number/quote` | `{amount}` | kWh for that amount |
| `POST /api/public/topups` | `{meter, amount, email, phone?}` | `reference`, `kwh`, `checkoutUrl` (Paystack for NGN, Stripe for USD) |
| `GET /api/public/topups/:reference` | | Payment status: `pending`, `paid` or `failed` |

`:number` is the number printed on the meter (`display_number`) or Acrel's `meterNo`. The public view never shows gateway IDs or customer details.

**Drop-in widget.** Paste this on the enapoint.com meter page:

```html
<div id="ena-topup" data-api="https://api.enapoint.com"></div>
<script src="https://api.enapoint.com/widget/topup-widget.js" defer></script>
```

**Payment webhooks.** Point Paystack to `https://api.enapoint.com/webhooks/paystack` and Stripe to `https://api.enapoint.com/webhooks/stripe` (event `checkout.session.completed`). Signatures are checked (HMAC-SHA512 for Paystack, `Stripe-Signature` for Stripe), and the amount and currency must match the pending top-up.

### Units sold on www.enapoint.com

The website takes the payment and this service holds the credit. On Netlify set `ENA_METER_BACKEND_URL` (this service's `https://` address) and `ENA_METER_BACKEND_KEY` (its `ADMIN_API_KEY`). Setting both opens top-ups for real money.

1. Register the meter here with `display_number` equal to the meter number on the website, and mark it verified on the website.
2. Before a payment the website calls `ready`. It is refused until the meter has sent an `EPI` reading and its relay can be switched.
3. After a payment the website calls `credit` with the order reference. Repeating the call never adds the units twice, so the website retries every two minutes for up to 14 days.
4. An order counts as delivered once the credit is added and, if the power was off, the meter has confirmed it is back on (Acrel's cloud: once Acrel has accepted the command).

## 6. Operator API

Send the header `x-api-key: <ADMIN_API_KEY>` with every call.

| Method and path | Purpose |
| --- | --- |
| `POST /api/admin/stations` | Create a franchise station `{name, country, owner_name, owner_email}` |
| `GET /api/admin/stations/:id/report?from&to` | kWh sold, kWh consumed and revenue for owner payout statements |
| `POST /api/admin/meters` | Register one meter `{gateway_sn, meter_sn, display_number, station_id, currency, tariff_per_kwh}` |
| `POST /api/admin/meters/bulk` | Register many from CSV (`Content-Type: text/csv`), header row as the fields above |
| `GET /api/admin/meters/:number` | Full meter record plus the last 50 ledger rows |
| `GET /api/admin/meters/:number/readings?from&to&limit` | Readings |
| `GET /api/admin/meters/:number/events` | Alarms |
| `POST /api/admin/meters/:number/control` | `{action: "on" \| "off" \| "refresh"}` |
| `GET /api/admin/meters/:number/ready` | Whether units can be sold: `{ready, reason}` |
| `POST /api/admin/meters/:number/credit` | Add a paid website order `{reference, kwh, amount, currency}`; safe to repeat |
| `POST /api/admin/meters/:number/adjust` | `{kwh, note}` manual correction |

## 7. Acrel error codes worth handling

| Code | Meaning | What the backend does |
| --- | --- | --- |
| 10004, 10005, 10006 | Token missing, timed out or wrong | Logs in again and retries once |
| 4904 | Gateway offline | Command stored as `failed`; retry once the gateway is back |
| 5099 | Another instruction is still running | Command stored as `failed`; retry later |
| 4001 | Bad authentication | Check the login name, password and AES key |
| 36006 | Device does not exist | Check `gatewaySn` and `meterSn` |

## 8. Security checklist

- Serve only over HTTPS. Keep `INGEST_SECRET`, `ADMIN_API_KEY` and payment secrets out of the code.
- Limit ingest to Acrel's IP addresses.
- Use a TLS MQTT listener (`mqtts://`) with its own username for Acrel.
- Take nightly database backups. The ledger is the money record.
- Start with `ACREL_CONTROL_ENABLED=false`, then enable it on one test meter before rollout.
