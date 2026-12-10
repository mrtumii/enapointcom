-- Links each shop.json product to its Product and Prices in the live Stripe account,
-- so Checkout charges real Stripe Price IDs and sales are reported per product in
-- the Stripe Dashboard. Written by the catalogue sync (netlify/lib/stripe-catalogue.mts).
CREATE TABLE IF NOT EXISTS stripe_catalogue (
  product_id      text PRIMARY KEY,           -- shop.json id, e.g. battery-10kwh
  stripe_product  text NOT NULL,
  price_ngn       text,                       -- Stripe Price ID for the naira price
  price_ngn_minor bigint,                     -- the kobo amount that Price charges
  price_usd       text,
  price_usd_minor bigint,                     -- the cent amount that Price charges
  image_url       text,                       -- first image on the Stripe Product
  account         text NOT NULL DEFAULT '',   -- Stripe account the IDs belong to
  synced_at       timestamptz NOT NULL DEFAULT now()
);
