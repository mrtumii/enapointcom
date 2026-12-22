# App Store page (draft)

**Do not submit yet.** Units must be on sale and proven on a real meter first: the name, the subtitle and the first two pictures are about buying them. Apple rejects apps whose main feature is switched off ([guideline 2.1](https://developer.apple.com/app-store/review/guidelines/)). TestFlight is fine before that.

## Fields to paste
- **Name (28 of 30):** ENA Point: Buy Power & Solar
- **Subtitle (28 of 30):** Units straight to your meter
- **Category:** Utilities. Second: Shopping
- **Keywords (100 at most):** `electricity,prepaid,meter,units,nepa,light,recharge,estate,battery,inverter,topup,kwh,nigeria`
- **Privacy policy:** https://www.enapoint.com/privacy
- **Support:** https://www.enapoint.com/contact
- **Marketing (optional):** https://www.enapoint.com
- **Price:** Free. **Countries:** Nigeria first
- **Copyright:** `[ASK OWNER: legal company name on the Apple account]`

**Description:**

> Buy units for your ENA prepaid meter, and see what's left before it runs out.
>
> Enter your meter number. Check the name and the price. Pay by card, bank transfer or USSD. Then follow your units until they are sent to your meter.
>
> • No account and no password
> • Pay for units directly. There is no wallet to fund
> • Save your meters and see each balance and last report
> • Every payment keeps its order number, even if your connection drops
> • Get help from any order and receive a case number straight away
> • Shop ENA batteries, portable power and solar
>
> For ENA prepaid meters only. This app does not sell tokens for AEDC, IBEDC or other electricity companies.
>
> Delivery of products is quoted separately. No refunds on products; faulty items are replaced.

Change the "ENA meters only" lines if Disco tokens are switched on (`disco.md`).

## Pictures, in order
Take them in the app once it shows real screens. Size 1320 x 2868. `proof/ios-app/` has test pictures with made-up meters: use them as a guide, not in the store.

| # | Screen | Caption | Complaint | True today? |
|---|---|---|---|---|
| 1 | Meters | See what's left before it runs out | 1 | Only for connected meters |
| 2 | Order, "sent to your meter" | See your units reach the meter | 1 | Not proven on a real meter |
| 3 | Buy units | No password. No code. Just your meter number | 2 | When units are on sale |
| 4 | Check before you pay | Pay for units, not a wallet | 5 | When units are on sale |
| 5 | Case number | Every problem gets a number | 3 | When PR 24 is live |
| 6 | Shop | Batteries and solar, with the full price | - | Yes |

## App privacy answers
Tracking: **No**. Collected, linked to the person, used for **App Functionality** only:
name, email address, phone number, physical address, purchase history, customer support, other data (meter number).
Not collected: payment info (typed on Paystack's or Stripe's page), location, contacts, photos, usage data, diagnostics.

## Age rating and export
Answer **None** or **No** to every content question. Encryption: already declared in the app as standard HTTPS only.

## Notes for the reviewer
> ENA Point sells prepaid electricity for ENA meters and physical energy products (batteries, solar). Both are used outside the app, so payments use Paystack and Stripe under guideline 3.1.3(e). Nothing digital is sold.
>
> There are no accounts, so no login is needed.
>
> To see a live meter: Power > Add a meter > `[ASK OWNER: number of a real test meter that is online]`.
> To see a purchase up to the payment page: open that meter > Buy units for this meter > Continue > Pay.
>
> Orders are kept on the phone. A payment is shown as sent only after our meter service accepts it.
