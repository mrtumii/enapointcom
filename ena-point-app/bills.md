# bills.md: airtime, data, TV, internet and exam PINs

Status, 2026-12-24: built for the app and for the website (`/bills`), and tested with a fake VTpass and in VTpass's test system. **Off** on the live site and in app version 1.0. The owner asked for "all other utility on VTpass" beside electricity, to rival BuyPower.

## What is included
| In the app | From VTpass | We check before payment |
|---|---|---|
| Airtime | MTN, Airtel, Glo, T2 (9mobile) | The phone number is a Nigerian one, ₦50 to ₦50,000 |
| Data | The same four | The plan and its price, read from VTpass |
| TV | DStv, GOtv, StarTimes | Part of the owner's name; DStv and GOtv can renew at the price VTpass gives |
| Internet | Smile, Spectranet | Smile account by email |
| Exam PINs | WAEC results, WAEC registration, JAMB | JAMB profile name |

Left out:
- **Showmax:** Apple's guideline 3.1.1 allows digital vouchers only through Apple's own payments.
- **Bank transfer, insurance, SMS, foreign airtime:** they need a licence, a longer form, or both.

## Rules
- The browser never sets a price. If a price moves between the review page and payment, no payment page opens.
- Bought only after Paystack confirms the money. A lost answer is asked about, never sent again (`netlify/lib/disco.mts`).
- "Delivered" without the PIN isn't delivered.
- Taking a kind off sale doesn't stop orders already paid for.
- Stuck orders show in the staff console under "Tokens and bills".

## Against BuyPower
Its app has a wallet, sign-in, custom meter names, refer-and-earn, and "Buy Again" ([App Store](https://apps.apple.com/ng/app/buypower/id1454231179)). Ours has no wallet and no sign-in (complaints 2 and 5), and "Buy again" on the first screen. Not built: custom names for Disco meters, referrals.

## Switching it on (owner)
1. Finish the steps in `disco.md` first; the keys, wallet and Paystack are shared.
2. In VTpass, Product Settings, tick every service above, on the test account and later on the live one. An unticked service refuses the purchase after the customer has paid (code 028).
3. In Netlify, set `BILLS_FEES` to `airtime=0, data=0, tv=100, internet=100`. Add `exam=100` once a WAEC and a JAMB PIN have been bought in the test system: on 2026-12-24 both were refused because they weren't ticked. That is naira added to each purchase. A kind you leave out isn't sold. Deploy Previews first, then Production.
4. On a preview, open `/api/disco/selftest?step=bill&service=mtn` (then `mtn-data`, `dstv`, `gotv`, `startimes`, `smile-direct`, `spectranet`, `waec`, `jamb`). Each buys something pretend.
5. Get VTpass's written confirmation (see `disco.md`) to cover these services too.
6. For the app: version 1.1 may sell (`SELLS_UNITS` in `ios/web/js/version.js`). Send it to Apple once the live site sells, with the notes in `growth/store-page.md`.

7. The website needs no new version. As soon as the live settings are in, `/bills` sells, and electricity and bills lead the home page and the menu. After the first real purchase, set `sellsDisco` to true in `site/settings.json`, run `node site/build.mjs` and publish, so Google lists the page too.

## Tried in VTpass's test system, 2026-12-24
Delivered: ten electricity companies with a token, airtime and data on all four networks, DStv and GOtv renewals, StarTimes, Smile and Spectranet (with its PIN).
**Aba** failed on all four tries (code 016), and **Kano** came back without a token, as in VTpass's own documentation. The live site leaves both out until a real purchase has worked; then list them in Netlify as `DISCO_PROVEN` = `kano-electric, aba-electric`. Test copies still sell them, so they can be tried again.

## When it can't be delivered
The customer gets the whole payment back once the owner approves it, as in `disco.md`. A real purchase to a wrong but working number is delivered, so it isn't refunded.

## Fees
**The owner chose on 2026-12-24:** ₦0 on airtime and data, ₦100 on TV, internet and exam PINs. So `BILLS_FEES` is `airtime=0, data=0, tv=100, internet=100, exam=100`. Check it against the real commission rates in the live VTpass account before launch.

Paystack takes 1.5%, plus ₦100 from ₦2,500 up. VTpass's sample answers show 3.5% commission on MTN airtime and 1.5% on DStv, but the real rates are in the live account. On those figures, with no fee:

| Sale | Commission | Paystack | Left |
|---|---|---|---|
| ₦500 MTN airtime | ₦17.50 | ₦7.50 | ₦10 |
| ₦5,000 MTN airtime | ₦175 | ₦175 | ₦0 |
| ₦6,000 DStv | ₦90 | ₦190 | -₦100 |
