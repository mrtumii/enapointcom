# Put the meter service online

This folder runs the whole meter service on one server: the API at `https://api.enapoint.com`, the MQTT broker at `mqtts://mqtt.enapoint.com:8883`, the database, and a daily backup. **It does not start sales.** Sales start only at step 6.

## You need

- A server with Ubuntu, Docker and Docker Compose. Use one that doesn't run Howfar: ports 80, 443 and 8883 must be free, and a problem with one app shouldn't stop the other.
- Access to the DNS records of enapoint.com.

## Steps

1. **Point two names at the server.** Add `A` records for `api` and `mqtt` in enapoint.com's DNS, both with the server's IP address. Leave the other records alone.
2. **Open ports 80, 443 and 8883** (TCP) in the server's firewall. Keep SSH open for yourself.
3. **Get the code and start it.** On the server:

   ```bash
   git clone https://github.com/mrtumii/enapointcom.git
   cd enapointcom/services/ena-meter-backend/deploy
   ./ena setup
   ```

   This writes `.env` with new random passwords, gets the certificates and starts everything. Passwords stay on this server.
4. **Test it with a simulated meter:**

   ```bash
   ./ena check
   ```

   Every line should say `PASS`. It checks the certificates, logins, a top-up, power off at zero and power back on. Then it removes its test meter.
5. **Connect one real meter and test it.**
   - *Meter or gateway that speaks our MQTT format, or Modbus-TCP through ena-edge:* run `./ena gateway <gatewaySn>`, then follow [edge/README.md](../edge/README.md).
   - *Meter on Acrel's cloud:* fill in the `ACREL_` lines in `.env`, give Acrel the address or MQTT login described in [INTEGRATION.md](../docs/INTEGRATION.md), and run `./ena update`.
   - Register it with `./ena meter`, using the same number and tariff as on the website. **A new meter starts at 0 kWh, so its power goes off at the first reading until it is topped up.** Use a meter nobody depends on.
   - Check that power really goes off at zero and comes back after a top-up. `./ena show <number>` shows its state.
6. **Start selling.** Only after step 5 works: run `./ena key` and add the two values it shows in Netlify, for the **Production** context only. Real payments for units open on the next deploy. To stop selling, remove them again.

## Everyday commands

Run `./ena` to see them all: status, logs, show a meter, backup, restore, update.

## Backups

The database is saved every day to `backups/`, and copies older than 14 days are removed. These files sit on the same server, so also turn on the hosting company's server backups or copy the folder somewhere else. `./ena restore <file>` puts one back. It saves the current data first, and changes nothing if the file is damaged.

Units used after a backup was made are billed again from the meter's next reading, but top-ups made after it are missing. Compare with the paid orders on the website after a restore.

## If something is wrong

| What you see | What to do |
| --- | --- |
| `doesn't point anywhere yet` | The DNS record is missing or new. Wait a few minutes and run `./ena setup` again. |
| `./ena check` fails on the certificate | Check that ports 80 and 443 are open and both names point to this server, then see `./ena logs`. |
| `./ena check` fails on `mqtts://` only | Check that port 8883 is open. |
| `port is already allocated` | Another app on this server uses port 80, 443 or 8883. |
| `Can sell units: no (no_energy_reading)` | The meter hasn't sent its energy total yet. Check its gateway. |
| `Can sell units: no (relay_control_off)` | The meter is on Acrel's cloud and `ACREL_CONTROL_ENABLED` is still `false`. |
