-- Enapoint prepaid metering schema (PostgreSQL 14+)

CREATE TABLE IF NOT EXISTS stations (
  id            BIGSERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  country       TEXT NOT NULL CHECK (country IN ('NG','US','QA','OTHER')),
  owner_name    TEXT,               -- franchise owner (investor), for payout reports
  owner_email   TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS customers (
  id            BIGSERIAL PRIMARY KEY,
  name          TEXT,
  email         TEXT,
  phone         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS meters (
  id              BIGSERIAL PRIMARY KEY,
  meter_no        TEXT NOT NULL UNIQUE,      -- Acrel meterNo, "<gatewaySn>_<meterSn>"
  gateway_sn      TEXT NOT NULL,
  meter_sn        TEXT NOT NULL,
  display_number  TEXT UNIQUE,               -- number printed on the meter / shown to customers
  station_id      BIGINT REFERENCES stations(id),
  customer_id     BIGINT REFERENCES customers(id),
  parent_meter_id BIGINT REFERENCES meters(id), -- tenant sub-accounts under a landlord supply
  currency        TEXT NOT NULL DEFAULT 'NGN' CHECK (currency IN ('NGN','USD','QAR')),
  tariff_per_kwh  NUMERIC(14,4) NOT NULL,
  balance_kwh     NUMERIC(14,4) NOT NULL DEFAULT 0,
  low_credit_kwh  NUMERIC(14,4) NOT NULL DEFAULT 5,
  last_epi        NUMERIC(16,4),             -- last billed EPI register (kWh)
  last_epi_at     TIMESTAMPTZ,
  relay_state     TEXT NOT NULL DEFAULT 'unknown' CHECK (relay_state IN ('on','off','unknown')),
  auto_cut        BOOLEAN NOT NULL DEFAULT false, -- true when the platform switched it off for zero credit
  comm_state      TEXT,                      -- ONLINE | OFFLINE
  last_seen_at    TIMESTAMPTZ,
  active          BOOLEAN NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (gateway_sn, meter_sn)
);

CREATE TABLE IF NOT EXISTS readings (
  id          BIGSERIAL PRIMARY KEY,
  meter_id    BIGINT REFERENCES meters(id),
  meter_no    TEXT NOT NULL,
  ts          TIMESTAMPTZ NOT NULL,
  source      TEXT NOT NULL,                 -- REALTIME | HISTORY
  comm_state  TEXT,
  epi         NUMERIC(16,4),
  p_kw        NUMERIC(14,4),
  data        JSONB NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (meter_no, ts, source)
);
CREATE INDEX IF NOT EXISTS readings_meter_ts ON readings (meter_id, ts DESC);

CREATE TABLE IF NOT EXISTS events (
  id          BIGSERIAL PRIMARY KEY,
  meter_id    BIGINT REFERENCES meters(id),
  gateway_sn  TEXT,
  meter_sn    TEXT,
  ts          TIMESTAMPTZ NOT NULL,
  code        TEXT NOT NULL,
  level       TEXT,
  message_en  TEXT,
  raw         JSONB NOT NULL,
  acknowledged BOOLEAN NOT NULL DEFAULT false,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_meter_ts ON events (meter_id, ts DESC);

-- Every change to a balance is a ledger row; balance_kwh is the running total.
CREATE TABLE IF NOT EXISTS ledger (
  id          BIGSERIAL PRIMARY KEY,
  meter_id    BIGINT NOT NULL REFERENCES meters(id),
  ts          TIMESTAMPTZ NOT NULL DEFAULT now(),
  kind        TEXT NOT NULL CHECK (kind IN ('topup','consumption','adjustment')),
  kwh         NUMERIC(14,4) NOT NULL,        -- + credit, - debit
  amount      NUMERIC(14,2),                 -- money, for top-ups
  currency    TEXT,
  reference   TEXT UNIQUE,                   -- payment reference for top-ups (idempotency)
  balance_after NUMERIC(14,4) NOT NULL,
  note        TEXT
);
CREATE INDEX IF NOT EXISTS ledger_meter_ts ON ledger (meter_id, ts DESC);

CREATE TABLE IF NOT EXISTS payments (
  id          BIGSERIAL PRIMARY KEY,
  reference   TEXT NOT NULL UNIQUE,
  provider    TEXT NOT NULL CHECK (provider IN ('paystack','stripe','manual')),
  meter_id    BIGINT NOT NULL REFERENCES meters(id),
  amount      NUMERIC(14,2) NOT NULL,
  currency    TEXT NOT NULL,
  kwh         NUMERIC(14,4) NOT NULL,
  email       TEXT,
  phone       TEXT,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed')),
  checkout_url TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at     TIMESTAMPTZ,
  raw         JSONB
);

CREATE TABLE IF NOT EXISTS commands (
  id          BIGSERIAL PRIMARY KEY,
  meter_id    BIGINT REFERENCES meters(id),
  method      TEXT NOT NULL,
  value       JSONB NOT NULL,
  reason      TEXT,
  status      TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','dry_run','failed')),
  error_code  TEXT,
  error_msg   TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at     TIMESTAMPTZ
);

-- Gateways connect to the enapoint.com MQTT broker (or are reached through Acrel's cloud).
CREATE TABLE IF NOT EXISTS gateways (
  gateway_sn     TEXT PRIMARY KEY,
  station_id     BIGINT REFERENCES stations(id),
  transport      TEXT NOT NULL DEFAULT 'mqtt' CHECK (transport IN ('mqtt','acrel_http')),
  password_hash  TEXT,                       -- scrypt hash of the gateway's MQTT password
  online         BOOLEAN NOT NULL DEFAULT false,
  last_status_at TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Commands sent over MQTT are acknowledged by the gateway.
ALTER TABLE commands DROP CONSTRAINT IF EXISTS commands_status_check;
ALTER TABLE commands ADD CONSTRAINT commands_status_check CHECK (status IN ('queued','sent','acked','dry_run','failed'));
ALTER TABLE commands ADD COLUMN IF NOT EXISTS transport TEXT;
ALTER TABLE commands ADD COLUMN IF NOT EXISTS acked_at TIMESTAMPTZ;
