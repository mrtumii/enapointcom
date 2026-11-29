# Services that run outside Netlify

`ena-meter-backend/` is the long-running ENA meter service: the enapoint.com MQTT broker
(`mqtt.enapoint.com:8883`), platform-side prepaid billing, relay control over MQTT or the
Acrel cloud, Paystack and Stripe top-ups, and the `ena-edge` Modbus-TCP site bridge.

It needs a server that stays up (a VM or container with PostgreSQL); Netlify Functions are
request-scoped and cannot hold MQTT connections open. The website in `public/` and the
functions in `netlify/` deploy to Netlify as before and are not affected by this folder.

- Protocol: `ena-meter-backend/docs/MQTT-PROTOCOL.md` (also published at /platform/mqtt)
- Run and test: `ena-meter-backend/README.md`
- Site bridge: `ena-meter-backend/edge/README.md`
