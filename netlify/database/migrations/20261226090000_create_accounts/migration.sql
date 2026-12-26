-- Optional customer accounts. An account is an email address: people prove it with a code
-- sent to that address, so there is no password to store. Buying never needs one.
--
-- 1. accounts holds the address and the meters saved in the app ("saved"). Orders are not
--    copied here: an account sees the paid orders that used its email address.
-- 2. account_codes holds each emailed code as a fingerprint. One per inbox per minute.
--    "inbox" is the address without a +tag, and "source" a fingerprint of the internet address
--    that asked. Both are only for limiting how many codes are sent.
-- 3. account_sessions holds a fingerprint of the key each signed-in phone keeps.
-- Deleting an account deletes its sessions with it. Orders stay: they are payment records.

CREATE TABLE "accounts" (
	"id" bigserial PRIMARY KEY,
	"email" text NOT NULL UNIQUE,
	"saved" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "account_codes" (
	"id" bigserial PRIMARY KEY,
	"email" text NOT NULL,
	"inbox" text NOT NULL,
	"source" text DEFAULT '' NOT NULL,
	"purpose" text NOT NULL,
	"minute" bigint NOT NULL,
	"code_hash" text NOT NULL,
	"tries" integer DEFAULT 0 NOT NULL,
	"used_at" timestamptz,
	"expires_at" timestamptz NOT NULL,
	"created_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "account_codes_minute_idx" ON "account_codes" ("inbox", "purpose", "minute");--> statement-breakpoint
CREATE INDEX "account_codes_created_idx" ON "account_codes" ("created_at");--> statement-breakpoint
CREATE TABLE "account_sessions" (
	"id" bigserial PRIMARY KEY,
	"account_id" bigint NOT NULL REFERENCES "accounts" ("id") ON DELETE CASCADE,
	"key_hash" text NOT NULL UNIQUE,
	"expires_at" timestamptz NOT NULL,
	"created_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "account_sessions_account_idx" ON "account_sessions" ("account_id");--> statement-breakpoint
CREATE INDEX "orders_email_idx" ON "orders" (lower("email"));
