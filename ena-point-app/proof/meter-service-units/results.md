# Units delivered through the ENA meter service (PR 22)

The meter was simulated and the payment providers were faked. No real meter was used and no command was sent to Acrel. No page layout changed, so there are no screenshots.

| Check | Result |
|---|---|
| A paid top-up is credited once, also when the webhook arrives twice | Pass |
| No payment page opens when the meter isn't ready or the meter service is down | Pass |
| Units bought while the service or gateway is offline wait, then the retry delivers them | Pass |
| A test-key payment never puts units on a real meter | Pass |
| Modbus-TCP meter (simulated), bridge, MQTT, billing: power off at zero, on again after a top-up | Pass |
| Four simultaneous credits for one order in PostgreSQL give one credit | Pass |
| Login to `iot.acrel-eem.com` with the shared test account | Pass |
| A real meter cuts off and reconnects | **Not tested** |

Run again: `npm test` here, and `npm test` in `services/ena-meter-backend` (set `TEST_DATABASE_URL` for the PostgreSQL check).
