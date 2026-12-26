-- Refer & Earn: ₦100 off a friend's first purchase, and ₦100 off the inviter's next one.
-- A discount on ENA's own fee, never money: there is no balance to hold or pay out.
--
-- 1. accounts.invite_code is made the first time somebody opens the invite page.
-- 2. rewards has one row for each friend's first delivered purchase. It is "waiting" for three days, then
--    "ready" or "void". Whether a ready one is used is read from the orders, so a purchase that is
--    refunded gives it back by itself.
--    An order that carries a discount says so in metadata.saving.
-- 3. saving_pages counts the payment pages opened with one discount, so one can't be used on many
--    pages at once. "key" is a fingerprint. Rows are deleted after two days.
-- 4. inbox_of is where an address delivers: ada+1@ and ada+2@ are one person.
-- Deleting an account deletes its rewards.

ALTER TABLE "accounts" ADD COLUMN "invite_code" text UNIQUE;--> statement-breakpoint
CREATE TABLE "rewards" (
	"id" bigserial PRIMARY KEY,
	"account_id" bigint NOT NULL REFERENCES "accounts" ("id") ON DELETE CASCADE,
	"order_id" bigint NOT NULL UNIQUE REFERENCES "orders" ("id") ON DELETE CASCADE,
	"state" text DEFAULT 'waiting' NOT NULL,
	"ready_at" timestamptz,
	"created_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "rewards_account_idx" ON "rewards" ("account_id");--> statement-breakpoint
CREATE TABLE "saving_pages" (
	"key" text PRIMARY KEY,
	"pages" integer NOT NULL,
	"opened_at" timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX "orders_reward_idx" ON "orders" (("metadata"->'saving'->>'reward')) WHERE "metadata"->'saving'->>'reward' IS NOT NULL;--> statement-breakpoint
CREATE INDEX "orders_invited_idx" ON "orders" ("id") WHERE "metadata"->'saving'->>'why' = 'friend';--> statement-breakpoint
CREATE FUNCTION inbox_of(email text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
	SELECT CASE WHEN host IN ('gmail.com', 'googlemail.com') THEN replace(base, '.', '') || '@gmail.com' ELSE base || '@' || host END
	FROM (SELECT split_part(split_part(lower(email), '@', 1), '+', 1) AS base, split_part(lower(email), '@', 2) AS host) AS parts
$$;
