# facts.md: checked against enapoint.com on 2026-12-20

Agents: only use facts from this file or enapoint.com. Lines marked [ASK OWNER] are unknown; never fill them yourself.

## Company
- Brand: ENA Plus. The Nigerian franchise trades as Enapoint.
- Tagline: "Power made where you use it." Also: "Solar, storage, conversion and prepaid metering. One company, one system, one account."
- HQ: 1354 Hancock St, Suite 304, Quincy, MA 02169, USA. +1 515 723 9517.
- Nigeria (franchise): No. 641 Samuel Jereton Mariere Rd, Apo–Gudu, Abuja. +234 817 918 9600.
- Qatar: Doha franchise, info@enapoint.com.
- Emails: info@enapoint.com (general), sales@enapoint.com (sales), signup@enapoint.com (meter registration). Replies within one working day.
- Site languages: English, French, Arabic. Theme colour: #16181b.
- WhatsApp number: [ASK OWNER]. Support hours: [ASK OWNER].

## Products (specs from /products; current prices are in `netlify/lib/shop.json`)
- Solar panels: monocrystalline and bifacial, 400 to 700+ Wp.
- ENA Slates (building-integrated roof); ENA Cladding (façades).
- ENA Powerwall: LiFePO4, 5 to 25 kWh usable, stackable.
- LIT LI: wall-mounted lithium battery, touchscreen, CAN and RS485 link to the inverter.
- ENA Hybrid BESS: lithium storage with a gas generator set under one controller.
- Hybrid inverters: 1 to 50+ kVA, single or three phase; PV, battery, grid and generator inputs. (Homepage says only "50+ kVA": owner to fix.)
- POPS portable power station: 300 W to 3 kW output, up to 4 kWh; charges from solar, mains or a vehicle.
- EV charging: AC, DC, hosted charging bays.
- Founding 50 home system (same kit for every home): 10 kVA hybrid inverter, 15 kWh LiFePO4, 4.76 kWp solar (8 × 595 W), 2 smart meters with remote monitoring. Runs AC, fridge and freezer, water pump, lights, fans, TV, Wi-Fi, home office. Lease-to-own: 30% deposit, balance over 24 months, written agreement signed before install. Price: [ASK OWNER].
- Warranty: batteries 5 years (/shop/terms). Every other product: [ASK OWNER].

## ENA Point app
- iPhone: on the App Store since 2026-12-25, https://apps.apple.com/app/id6850918003. Free, iOS 15 or later. Version 1.0 has the shop, orders, help and ENA meter checking. It does not sell units or Disco tokens.
- Android: not on Google Play yet (2026-12-25).

## Selling rules
- Buy online in naira or US dollars. Prices include Nigerian VAT. Delivery quoted separately and paid by the customer.
- Products: no refunds, only replacement. Electricity tokens and bills that are never delivered: the full amount goes back to the way the customer paid, once the owner approves the refund (owner, 2026-12-24). Delivery: 1 week within West Africa; 2 weeks outside West Africa and Europe; batteries delivered in West Africa only.
- States where ENA installs outside FCT Abuja: [ASK OWNER].

## Prepaid metering (from /meter and /contact)
- Customer enters meter number, receipt email, alert phone and an amount in naira. Presets: ₦1,000, ₦2,000, ₦5,000, ₦10,000, ₦20,000. Price is quoted against the meter's own tariff before payment.
- Pay by card, bank transfer or USSD (Nigeria); card (US).
- **Delivery to a real meter is not proven yet (2026-12-22).** The live site takes no real money for units until it is. Do not claim credit "in seconds", a 14-day offline queue or a backup token.
- The meter switches off only when credit runs out. "Check a meter" shows the last reading in kWh.
- Register a meter at /register (about 2 minutes); operators bulk-register by CSV.
- ENA meters are offered on the site by quote only (single and three phase, `metersForSale` in `site/build.mjs`). Price of each: [ASK OWNER]. Photo of each: [ASK OWNER]; the site shows a drawing and says so.
- Backend: Acrel IoT EMS. Balance, load and energy over HTTPS or MQTT; tamper, reverse-flow and offline alarms; remote on/off, refresh, top-up; 90 days history per meter via API.
- Specs: MQTT 3.1.1 over TLS (QoS 1) or HTTPS; NB-IoT with GPRS fallback; accuracy Class 1; single and three phase; Modbus-TCP via ENA site bridge.
- Landlords and estates: tenant sub-accounts, each with its own balance and history. Auto top-up at a kWh floor. Operator console: CSV registration, vending API, monthly revenue reconciliation.
- Who sets a meter's tariff: [ASK OWNER]. NERC / meter approval status: [ASK OWNER].
- Disco tokens (AEDC, Ikeja and others): the owner asked for this on 2026-12-22. The code is built and switched off. No supplier is connected, so never say we sell Disco tokens yet. The site lists the 12 companies as "Coming soon" while `sellsDisco` is false in `site/settings.json`. See `disco.md`.

## Stations (from /grid): NOT in the app at launch
- 20 kW to 2.5 MW; mini-grid, microgrid, grid-tied hybrid; estates, markets, clinics, campuses, industrial.
- Equipment supply, design and build, or captive power (pay per kWh or availability, no upfront capital).
- Station ownership / "Join the grid": the site says it is information only, not an offer of securities, returns not guaranteed. The app must not promote or sell it until the owner confirms regulatory clearance.

## Data and privacy
- Nigerian meter and payment data processed under the NDPR. Access or deletion requests: info@enapoint.com. Policy: /privacy.
