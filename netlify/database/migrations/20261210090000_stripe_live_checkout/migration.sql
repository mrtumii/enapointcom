-- Live Stripe Checkout for the shop and meter top-ups.
--
-- 1. Money columns. The largest catalogue price (33,000,000 naira) does not fit a
--    32-bit kobo amount, so products.price_kobo becomes bigint.
-- 2. orders gains a currency (amount_kobo now holds the charged amount in that
--    currency's minor unit: kobo for NGN, cents for USD) and the Stripe Checkout
--    Session id, unique so a session can only ever settle one order.
-- 3. stripe_events records every webhook event id that has been processed, so a
--    redelivered event is acknowledged without being applied twice.
-- 4. soundbox_announcements queues "payment received" messages for the Pi soundbox.
-- 5. The catalogue is replaced by the owner's 2026 price sheet (prices include VAT).
--    The earlier range is marked discontinued rather than deleted, so product
--    updates and stock rows that point at it are kept.

ALTER TABLE "products" ALTER COLUMN "price_kobo" TYPE bigint;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "currency" text DEFAULT 'NGN' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "stripe_session_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "orders_stripe_session_idx" ON "orders" ("stripe_session_id") WHERE "stripe_session_id" IS NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "stripe_events" (
	"id" text PRIMARY KEY,
	"type" text NOT NULL,
	"session_id" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "soundbox_announcements" (
	"id" bigserial PRIMARY KEY,
	"order_id" integer,
	"gateway_sn" text DEFAULT '' NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"sent_at" timestamp
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "soundbox_announcements_order_idx" ON "soundbox_announcements" ("order_id", "gateway_sn") WHERE "order_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "soundbox_announcements_status_idx" ON "soundbox_announcements" ("status", "created_at");--> statement-breakpoint
UPDATE "products" SET "status" = 'discontinued', "updated_at" = now() WHERE "slug" NOT IN ('battery-1kwh','battery-2-5kwh','battery-5kwh','battery-10kwh','battery-15kwh','battery-20kwh','battery-30kwh','battery-50kwh','battery-100kwh','battery-200kwh','pops-charging-station','pops-300','flexible-panel-200w','bipv','solar-roof-tiles');--> statement-breakpoint
INSERT INTO "products" ("slug","name","category","tagline","description","price_kobo","price_note","status","specs","sort_order") VALUES
('battery-1kwh','ENA Lithium Battery 1 kWh','storage','Per unit','Home Essential. 1 kWh LiFePO4 battery with smart BMS. 6,000+ cycles, 95% depth of discharge, 5-year warranty. Ex-warehouse Abuja; installation quoted separately.',77000000,'VAT included, per unit','available','[]',200),
('battery-2-5kwh','ENA Lithium Battery 2.5 kWh','storage','Per unit','Home Essential. 2.5 kWh LiFePO4 battery with smart BMS. 6,000+ cycles, 95% depth of discharge, 5-year warranty. Ex-warehouse Abuja; installation quoted separately.',117800000,'VAT included, per unit','available','[]',210),
('battery-5kwh','ENA Lithium Battery 5 kWh','storage','Per unit','Home. 5 kWh LiFePO4 battery with smart BMS. 6,000+ cycles, 95% depth of discharge, 5-year warranty. Ex-warehouse Abuja; installation quoted separately.',145000000,'VAT included, per unit','available','[]',220),
('battery-10kwh','ENA Lithium Battery 10 kWh','storage','Per unit','Home+. 10 kWh LiFePO4 battery with smart BMS. 6,000+ cycles, 95% depth of discharge, 5-year warranty. Ex-warehouse Abuja; installation quoted separately.',270000000,'VAT included, per unit','available','[]',230),
('battery-15kwh','ENA Lithium Battery 15 kWh','storage','Per unit','Villa. 15 kWh LiFePO4 battery with smart BMS. 6,000+ cycles, 95% depth of discharge, 5-year warranty. Ex-warehouse Abuja; installation quoted separately.',386000000,'VAT included, per unit','available','[]',240),
('battery-20kwh','ENA Lithium Battery 20 kWh','storage','Per unit','Villa+. 20 kWh LiFePO4 battery with smart BMS. 6,000+ cycles, 95% depth of discharge, 5-year warranty. Ex-warehouse Abuja; installation quoted separately.',460000000,'VAT included, per unit','available','[]',250),
('battery-30kwh','ENA Lithium Battery 30 kWh','storage','Per unit','Business. 30 kWh LiFePO4 battery with smart BMS. 6,000+ cycles, 95% depth of discharge, 5-year warranty. Ex-warehouse Abuja; installation quoted separately.',610000000,'VAT included, per unit','available','[]',260),
('battery-50kwh','ENA Lithium Battery 50 kWh','storage','Per unit','Commercial. 50 kWh LiFePO4 battery with smart BMS. 6,000+ cycles, 95% depth of discharge, 5-year warranty. Ex-warehouse Abuja; installation quoted separately.',930000000,'VAT included, per unit','available','[]',270),
('battery-100kwh','ENA Lithium Battery 100 kWh','storage','Per unit','Industrial. 100 kWh LiFePO4 battery with smart BMS. 6,000+ cycles, 95% depth of discharge, 5-year warranty. Ex-warehouse Abuja; installation quoted separately.',1750000000,'VAT included, per unit','available','[]',280),
('battery-200kwh','ENA Lithium Battery 200 kWh','storage','Per unit','Grid-Scale. 200 kWh LiFePO4 battery with smart BMS. 6,000+ cycles, 95% depth of discharge, 5-year warranty. Ex-warehouse Abuja; installation quoted separately.',3300000000,'VAT included, per unit','available','[]',290),
('pops-charging-station','POPS Smart Charging Station','portable','Per unit','Desktop charging hub with Qi fast-charge pad, USB-C PD and USB-A outputs, cable management and an aluminium finish.',13500000,'VAT included, per unit','available','[]',300),
('pops-300','ENA POPS 300','portable','Per unit','Portable outdoor charging station with pure-sine AC, USB-C PD and LED display. Charges from solar, AC or car.',38000000,'VAT included, per unit','available','[]',310),
('flexible-panel-200w','ENA Flexible Solar Panel 200W','solar','Per 200W panel','Ultra-thin, lightweight A-grade monocrystalline panel that curves to rooftops, boats, vans and bespoke surfaces.',35000000,'VAT included, per 200W panel','available','[]',320),
('bipv','ENA BIPV (Building-Integrated PV)','custom','Custom quote','Solar built into facades, canopies, skylights and roofing. Custom design, fabrication and installation.',NULL,'on request','available','[]',330),
('solar-roof-tiles','ENA Solar Roof Tiles','custom','Custom quote','Weather-sealed solar roofing with the look of premium tile, tailored to each roof. Custom order based on load.',NULL,'on request','available','[]',340)
ON CONFLICT ("slug") DO UPDATE SET "name" = EXCLUDED."name", "category" = EXCLUDED."category", "tagline" = EXCLUDED."tagline",
  "description" = EXCLUDED."description", "price_kobo" = EXCLUDED."price_kobo", "price_note" = EXCLUDED."price_note",
  "status" = 'available', "sort_order" = EXCLUDED."sort_order", "updated_at" = now();--> statement-breakpoint
-- Stock starts at zero: set real counts in the console (Stock > upload CSV). Paid
-- orders decrement these rows; they never go below zero.
INSERT INTO "stock_items" ("sku","product_id","name","warehouse","quantity","reorder_level","unit_cost_kobo") VALUES
('BAT-1KWH',(SELECT id FROM products WHERE slug='battery-1kwh'),'ENA Lithium Battery 1 kWh','abuja-hq',0,0,NULL),
('BAT-2-5KWH',(SELECT id FROM products WHERE slug='battery-2-5kwh'),'ENA Lithium Battery 2.5 kWh','abuja-hq',0,0,NULL),
('BAT-5KWH',(SELECT id FROM products WHERE slug='battery-5kwh'),'ENA Lithium Battery 5 kWh','abuja-hq',0,0,NULL),
('BAT-10KWH',(SELECT id FROM products WHERE slug='battery-10kwh'),'ENA Lithium Battery 10 kWh','abuja-hq',0,0,NULL),
('BAT-15KWH',(SELECT id FROM products WHERE slug='battery-15kwh'),'ENA Lithium Battery 15 kWh','abuja-hq',0,0,NULL),
('BAT-20KWH',(SELECT id FROM products WHERE slug='battery-20kwh'),'ENA Lithium Battery 20 kWh','abuja-hq',0,0,NULL),
('BAT-30KWH',(SELECT id FROM products WHERE slug='battery-30kwh'),'ENA Lithium Battery 30 kWh','abuja-hq',0,0,NULL),
('BAT-50KWH',(SELECT id FROM products WHERE slug='battery-50kwh'),'ENA Lithium Battery 50 kWh','abuja-hq',0,0,NULL),
('BAT-100KWH',(SELECT id FROM products WHERE slug='battery-100kwh'),'ENA Lithium Battery 100 kWh','abuja-hq',0,0,NULL),
('BAT-200KWH',(SELECT id FROM products WHERE slug='battery-200kwh'),'ENA Lithium Battery 200 kWh','abuja-hq',0,0,NULL),
('POPS-CS',(SELECT id FROM products WHERE slug='pops-charging-station'),'POPS Smart Charging Station','abuja-hq',0,0,NULL),
('POPS-300',(SELECT id FROM products WHERE slug='pops-300'),'ENA POPS 300','abuja-hq',0,0,NULL),
('PNL-FLEX-200',(SELECT id FROM products WHERE slug='flexible-panel-200w'),'ENA Flexible Solar Panel 200W','abuja-hq',0,0,NULL)
ON CONFLICT ("sku") DO NOTHING;
