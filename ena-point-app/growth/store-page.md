# App Store page (draft)

The owner decided on 2026-12-22 to launch the app now and add units later. So version 1.0 is a **shop and meter checker**, and this page must not promise units. The wording for later is at the end.

## Fields to paste for 1.0
- **Name (28 of 30):** ENA Point: Solar & Batteries
- **Subtitle (29 of 30):** Shop power. Check your meter.
- **Category:** Shopping. Second: Utilities
- **Keywords (100 at most):** `inverter,lithium,battery,lifepo4,panel,backup,power station,prepaid,energy,electricity,kwh,nigeria`
- **Privacy policy:** https://www.enapoint.com/privacy
- **Support:** https://www.enapoint.com/contact
- **Marketing:** https://www.enapoint.com/app
- **Price:** Free. **Countries:** Nigeria first
- **Copyright:** `[ASK OWNER: legal company name on the Apple account]`

**Description:**

> Shop ENA batteries, portable power stations and solar, with the full price shown before you pay.
>
> • Prices in naira or US dollars, with Nigerian VAT included
> • Pay on a secure payment page. We never see your card details
> • No account and no password
> • Every payment keeps its order number, even if your connection drops
> • Get help from any order and receive a case number straight away
>
> Have an ENA prepaid meter? Register it in the app. If it is connected to our network, save it to see its last reported balance and set a weekly reminder to check it.
>
> Delivery is quoted separately after you order. Lithium batteries are delivered within West Africa only. No refunds on products; faulty items are replaced.

## Pictures, in order
Ready to upload, 1320 x 2868 (the 6.9-inch size; Apple shrinks them for smaller phones). They show the real screens and the shop's own products and prices, with no made-up meters or orders. The files are in the project's files, `ena-iphone-app/ena-point-app-store-pictures.zip`. Make new ones when prices on them change.

| # | Screen | Caption |
|---|---|---|
| 1 | Shop | Batteries, portable power and solar |
| 2 | Battery sizes | Pick a size and see the price |
| 3 | Product | No account and no password |
| 4 | Shop | Pay in naira or US dollars |
| 5 | Meters | Check your connected ENA meter |
| 6 | Help | Help with every order |

## App privacy answers
Tracking: **No**. Collected, linked to the person, used for **App Functionality** only:
name, email address, phone number, physical address, purchase history, customer support, other data (meter number).
Not collected: payment info (typed on Paystack's or Stripe's page), location, contacts, photos, usage data, diagnostics.

## Age rating and export
Answer **None** or **No** to every content question. Encryption: already declared in the app as standard HTTPS only.

## Notes for the reviewer
> ENA Point sells physical energy products (batteries, portable power stations, solar). They are used outside the app, so payments use Stripe or Paystack under guideline 3.1.3(e). Nothing digital is sold.
>
> There are no accounts, so no login is needed.
>
> To see a purchase: Shop > any product > Pay. The payment page opens in the app. Orders are real, so please stop there.
>
> Meters: owners of ENA prepaid meters can register a meter and see its last report. Only meters connected to our network show a reading. This version does not sell electricity.

## Later, when units are on sale
Only after a real top-up has reached a real meter. Version 1.0 can't sell units, even after the website does. Set `SELLS_UNITS` in `ios/web/js/version.js`, raise the version, and submit it with new notes: Apple's [guideline 2.3.1](https://developer.apple.com/app-store/review/guidelines/) forbids features the reviewer wasn't told about.
- **Name:** ENA Point: Buy Power & Solar. **Subtitle:** Units straight to your meter. **Category:** Utilities
- **First lines:** Buy units for your ENA prepaid meter, and see what's left before it runs out. Enter your meter number. Check the name and the price. Pay by card, bank transfer or USSD. Then follow your units until they are sent to your meter.
- **Pictures:** meters, order "sent to your meter", buy units, check before you pay, case number, shop.
- With bills on (`bills.md`), say in the notes for the reviewer: "New in this version: electricity tokens for Nigerian electricity companies, airtime, mobile data, TV subscriptions (DStv, GOtv, StarTimes), home internet and exam PINs (WAEC, JAMB). All are used outside the app, so payments use Paystack under guideline 3.1.3(e)." Apple decides; exam PINs are the likeliest question. In the privacy answers, "other data" then also covers smartcard numbers and JAMB profile codes. New pictures: home, token ready, data plans, TV renewal, check before you pay.
- Say "For ENA prepaid meters only", unless Disco tokens are on too (`disco.md`).
