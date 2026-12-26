# App Store page

**1.0 is live (2026-12-25).** Its page is below; the draft for 1.1 is at the end.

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

## Version 1.1: utilities (draft, for the owner to approve)
Owner, 2026-12-25: the app sells only utilities, and products are adverts. So 1.1 sells electricity, airtime, data, TV, internet and exam PINs, and shows batteries and solar without a Pay button. Send it to Apple only once the live site really sells them: the app sells nothing until `/api/shop` lists them (`bills.md`). If something is not on sale that day, take it out of the words below.

- **Name (30 of 30):** ENA Point: Electricity & Bills
- **Subtitle (27 of 30):** Units, airtime, data and TV
- **Category:** Utilities. Second: Shopping
- **Keywords (90 of 100):** `prepaid,meter,token,light,power,recharge,topup,internet,exam,pin,solar,battery,kwh,nigeria`
- **What's new:** Buy electricity, airtime, data, TV, internet and exam PINs. A new, simpler look: the amount is on the first screen, and your meter is remembered. Batteries and solar are now sold on our website, and orders you already made stay in Orders.

**Description:**

> Buy electricity for your prepaid meter, and pay for airtime, data, TV, internet and exam PINs.
>
> • Choose an amount and your meter. You see the name on the meter and the full price before you pay
> • Your token shows in the app and stays in your orders
> • No account, no password and no wallet to fund
> • Pay by card, bank transfer or USSD on Paystack's page. We never see your card details
> • If we can't deliver, our team approves a full refund to the way you paid
> • Get help from any order and receive a case number straight away
>
> Have an ENA prepaid meter? Save it to see its last reported balance.
>
> You can also look through ENA batteries, portable power and solar. They are sold on enapoint.com, not in the app.

**Notes for the reviewer:**

> New in this version: electricity tokens for Nigerian electricity companies, airtime, mobile data, TV subscriptions (DStv, GOtv, StarTimes), home internet and exam PINs (WAEC, JAMB). All are used outside the app, so payments use Paystack under guideline 3.1.3(e). Nothing used inside the app is sold.
>
> Physical products are no longer sold in the app. The Products tab shows them, with a contact form and a link to our website.
>
> There are no accounts, so no login is needed. To see a purchase: Home > Continue > add a meter > Continue > Pay. Orders are real, so please stop at the payment page.

Apple decides; exam PINs are the likeliest question. In the privacy answers, "other data" then also covers smartcard numbers and JAMB profile codes. **New pictures are needed:** home, check before you pay, token ready, data plans, TV renewal, orders.

## Version 1.2: optional accounts (draft, for the owner to approve)
Everything in 1.1, plus an account for people who want one. If 1.1 is never sent, use 1.1's words with these changes. Turn `ACCOUNTS` on **before** sending it, so the reviewer sees what customers will (`accounts.md`).

- **What's new:** Sign in with an email code to see your meters and past tokens on another phone. It's optional: you can still buy without an account.
- **Description:** "No account, no password and no wallet to fund" becomes "No account needed, no password and no wallet to fund".
- **Notes for the reviewer:** replace "There are no accounts, so no login is needed" with:
> An account is optional, and everything can be bought without one. To see it: Help > Sign in or make an account, enter any email you can read, and type the 6-digit code. To delete it: Help > Your account > Delete my account.
- **Sign-in required for review:** No.
- **Privacy answers:** the same data types as before. The meters a customer saves are now also kept on our server when they sign in.

## Version 1.3: Refer & Earn (draft, for the owner to approve)
Everything in 1.2, plus invites. If 1.2 is never sent, add its changes too. Turn `ACCOUNTS` and `INVITES` on **before** sending it (`invites.md`).

- **What's new:** Invite a friend. They get ₦100 off their first purchase of electricity or TV from ₦1,000, and you get ₦100 off your next one after theirs is delivered.
- **Notes for the reviewer**, added to 1.2's:
> The app has an optional invite code. It takes ₦100 off our service charge on a first purchase of electricity or TV. It is a discount: no money, points or balance is held, and nothing can be cashed out. To see it: Home > Give ₦100, get ₦100.
- **Privacy answers:** the same data types as before.

## Version 1.4: the wallet (draft, for the owner to approve)
Everything in 1.3, plus a wallet. **Don't send it before the lawyer and Paystack have said yes in writing** (`wallet.md`). Apple may ask for proof of a licence, and wants apps that hold people's money to come from a company account (guideline 5.1.1(ix) names financial services).

- **What's new:** Add money to a wallet and pay for power and bills with one tap. It's optional, and you can send your money back to yourself at any time.
- **Description:** "no wallet to fund" becomes "you never need a wallet".
- **Notes for the reviewer**, added to 1.3's:
> The app has an optional wallet for people who are signed in. Money is added through Paystack, pays only for electricity and bills used outside the app, and can be sent back to the customer in full. It can't be sent to other people. To see it: Help > Wallet.
- **Privacy answers:** add **Other Financial Info** (the wallet balance), linked to the person, for app functionality. The app's privacy file says the same.
