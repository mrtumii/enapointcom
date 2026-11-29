-- Publishes the ENA meter backend as the newest entry in the public updates feed.
-- Idempotent: does nothing if an update with this title already exists.
INSERT INTO "product_updates" ("product_id","title","body","kind","published")
SELECT (SELECT id FROM products WHERE slug = 'ena-prepaid-meter'),
       'ENA Meter backend is live',
       'Every ENA prepaid meter now reports into enapoint.com in real time. Readings and alarms arrive from the Acrel IoT EMS over HTTPS or MQTT, balances update as energy is used, and operators can switch a meter, refresh it or apply a top-up remotely. Each meter keeps 90 days of reading history, and anyone with a meter number can check its live balance on the metering page.',
       'release', true
WHERE NOT EXISTS (SELECT 1 FROM "product_updates" WHERE "title" = 'ENA Meter backend is live');
