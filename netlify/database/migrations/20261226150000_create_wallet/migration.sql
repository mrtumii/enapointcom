-- The wallet (off until the owner turns it on): naira a customer can spend here or take back.
--
-- 1. wallet_entries is the money log. Every change is one line, and a line is never changed or deleted.
--    "key" makes each event count once, however often we hear about it.
-- 2. wallets holds the sum of those lines, kept by a trigger and by nothing else. It can't go below zero,
--    and its row is the lock that puts two payments at the same moment in line.
--    A frozen wallet takes money in but lets none out, until a person has looked. Only a payment the bank took back can leave it.
-- 3. wallet_withdrawals is money on its way back to the payment it came from. One row per payment.
--      waiting    the owner hasn't approved it yet
--      sending    Paystack has it
--      sent
--      help       nobody knows whether it went, or Paystack needs a person. It is never sent again by itself
--      returned   put back in the wallet
-- "live" keeps test money and real money apart. There is no link to accounts, so these records outlive a deleted account.

CREATE TABLE "wallets" (
	"account_id" bigint NOT NULL,
	"live" boolean NOT NULL,
	"balance_kobo" bigint DEFAULT 0 NOT NULL CONSTRAINT "wallet_enough" CHECK ("balance_kobo" >= 0),
	"frozen" text DEFAULT '' NOT NULL,
	PRIMARY KEY ("account_id", "live")
);
--> statement-breakpoint
CREATE TABLE "wallet_entries" (
	"id" bigserial PRIMARY KEY,
	"account_id" bigint NOT NULL,
	"live" boolean NOT NULL,
	"kobo" bigint NOT NULL CHECK ("kobo" <> 0),
	"kind" text NOT NULL CHECK (("kind" IN ('spend', 'withdraw', 'reversed')) = ("kobo" < 0) AND "kind" IN ('topup', 'spend', 'refund', 'withdraw', 'return', 'reversed')),
	"order_id" integer NOT NULL REFERENCES "orders" ("id"),
	"key" text NOT NULL UNIQUE,
	"created_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "wallet_entries_account_idx" ON "wallet_entries" ("account_id", "live", "id");--> statement-breakpoint
CREATE TABLE "wallet_withdrawals" (
	"id" bigserial PRIMARY KEY,
	"account_id" bigint NOT NULL,
	"live" boolean NOT NULL,
	"order_id" integer NOT NULL REFERENCES "orders" ("id"),
	"kobo" bigint NOT NULL CHECK ("kobo" > 0),
	"state" text DEFAULT 'waiting' NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"created_at" timestamptz DEFAULT now() NOT NULL,
	"changed_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "wallet_withdrawals_account_idx" ON "wallet_withdrawals" ("account_id", "live");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_tap_idx" ON "orders" (("metadata"->>'tap')) WHERE "metadata"->>'tap' IS NOT NULL;--> statement-breakpoint
CREATE INDEX "orders_buyer_idx" ON "orders" (("metadata"->>'buyer')) WHERE "metadata"->>'buyer' IS NOT NULL;--> statement-breakpoint
CREATE FUNCTION wallet_add() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	INSERT INTO wallets (account_id, live) VALUES (NEW.account_id, NEW.live) ON CONFLICT DO NOTHING;
	UPDATE wallets SET balance_kobo = balance_kobo + NEW.kobo WHERE account_id = NEW.account_id AND live = NEW.live AND (NEW.kobo > 0 OR frozen = '' OR NEW.kind = 'reversed');
	IF NOT FOUND THEN
		RAISE EXCEPTION 'this wallet is frozen' USING ERRCODE = 'check_violation';
	END IF;
	RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER "wallet_entries_add" AFTER INSERT ON "wallet_entries" FOR EACH ROW EXECUTE FUNCTION wallet_add();--> statement-breakpoint
CREATE FUNCTION wallet_keep() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'the money log is never changed';
END $$;
--> statement-breakpoint
CREATE TRIGGER "wallet_entries_keep" BEFORE UPDATE OR DELETE ON "wallet_entries" FOR EACH ROW EXECUTE FUNCTION wallet_keep();
