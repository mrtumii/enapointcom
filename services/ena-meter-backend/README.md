# ENA meter backend

This is the backend for Enapoint prepaid meters, which are built by Acrel. It does these things:

- runs the enapoint.com **MQTT broker** (TLS, per-gateway passwords and topic rules), the supported protocol for prepaid meters
- includes **ena-edge** (`edge/`), a site bridge that reads Modbus-TCP meters and talks to enapoint.com over MQTT
- receives meter readings and alarms from Acrel's IoT EMS, by HTTP or MQTT
- keeps each meter's prepaid balance and deducts the energy used
- switches meters off at zero credit and back on after a top-up, over MQTT, or through Acrel remote control for meters on Acrel's cloud
- takes top-ups through Paystack (₦) and Stripe ($)
- serves the API and the drop-in top-up widget for www.enapoint.com

Documents:

- MQTT protocol (topics, messages, commands, acks): [docs/MQTT-PROTOCOL.md](docs/MQTT-PROTOCOL.md)
- Modbus-TCP bridge setup: [edge/README.md](edge/README.md)
- Acrel EMS integration and the open questions for Acrel: [docs/INTEGRATION.md](docs/INTEGRATION.md)

## Put it on a server

Follow [deploy/README.md](deploy/README.md): one command starts this service with HTTPS, the MQTT broker, its database and daily backups.

## Run it for development

You need Node.js 20 or newer and PostgreSQL 14 or newer.

```bash
cp .env.example .env        # fill in the values
npm install
npm run migrate             # creates the tables
npm start                   # listens on PORT (8080)
```

Check that it is up with `curl http://localhost:8080/health`.

## Test it

```bash
npm test                                                   # unit and API tests, no database needed
TEST_DATABASE_URL=postgres://user@host/emptydb npm test    # adds the PostgreSQL end-to-end test
```

The MQTT test runs the whole chain over real sockets: a simulated Modbus-TCP meter, ena-edge, the broker and billing. It checks cut-off at zero over MQTT, the relay register write and its ack, and reconnect after a top-up. It also checks that a wrong password is refused and that one gateway cannot bill or command another gateway's meters. The other tests check the AES login encryption against OpenSSL and run a mock Acrel server (login, control, token expiry). They also cover billing (baseline, deductions, cut-off, reconnect, duplicates, register resets), payment idempotency, webhook signatures, and a full register → ingest → pay → credit flow.

## Layout

```
src/acrel/       AES crypto, payload normalisation, remote-control client
src/services/    billing (balances, relay decisions), payments, ingest
src/mqtt/        enapoint.com MQTT broker (auth, topic rules, message handling)
src/services/commands.js  sends commands over MQTT or Acrel HTTP and matches acks
src/ingest/      optional subscriber for an external broker
edge/            ena-edge Modbus-TCP to MQTT bridge, register-map template, systemd unit
src/db/repo.js   PostgreSQL queries
src/app.js       HTTP routes
db/schema.sql    tables
deploy/          server setup (Docker) and the ./ena command
public/          top-up widget for enapoint.com
test/            node:test suites
```

## Going live

1. Set up the server ([deploy/README.md](deploy/README.md)), then register one gateway and fill in its meter model's register map (edge/README.md).
2. Run with `ACREL_CONTROL_ENABLED=false`, register one meter and confirm readings arrive. (That flag only affects Acrel HTTP; MQTT gateway commands are always live.)
3. Make a small test top-up and watch the ledger.
4. Turn on control for that one meter's site, then check that switch-off at zero and reconnect after a top-up both work.
5. Bulk-register the rest of the network from CSV.
