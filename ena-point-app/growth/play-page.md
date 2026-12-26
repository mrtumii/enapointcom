# Google Play page (draft)

Version 1.0 is a shop and meter checker, the same as on the iPhone (`store-page.md`). It must not promise units.

## Fields to paste for 1.0
- **App name (28 of 30):** ENA Point: Solar & Batteries
- **Short description (77 of 80):** Shop batteries, portable power and solar. Check your connected ENA meter too.
- **Full description:** the description in `store-page.md`
- **Category:** Shopping. **Tags:** choose the closest ones Google offers
- **Email:** info@enapoint.com. **Website:** https://www.enapoint.com/app. **Phone:** +234 817 918 9600
- **Privacy policy:** https://www.enapoint.com/privacy
- **Price:** Free. **Countries:** Nigeria first
- **Pictures:** in the project's files, `ena-android-app/`: icon 512 x 512, feature graphic 1024 x 500, and six phone pictures 1080 x 1920

## App content answers
| Question | Answer |
|---|---|
| Ads | No |
| App access | All functionality is available without special access |
| Content rating | Category: utility, productivity, communication or other. The app sells physical goods. No to violence, sex, language, drugs, gambling and sharing location |
| Target audience | 18 and over |
| News, health, government app | No |
| Financial features | My app doesn't provide any financial features |
| Advertising ID | No |

## Data safety
- Collects or shares data: **Yes, collects**. Encrypted in transit: **Yes**. Can people ask for deletion: **Yes** (Help, "Ask us to delete my data", or info@enapoint.com). From version 1.2 people can make an account (email and a code, no password). Account deletion address: https://www.enapoint.com/delete-account
- Collected, for **App functionality** only, not processed only for a moment: name, email address, phone number, address, purchase history, other in-app messages (help requests), other info (meter number). Each is optional except when ordering, registering a meter or writing to us.
- Not collected: payment info (typed on Paystack's or Stripe's page), location, contacts, photos, app activity, diagnostics, device IDs.
- Shared: No. Once Refer & Earn is on (`invites.md`), email, phone number, purchase history and other info are also used for **Fraud prevention**. Paystack, Stripe and our other providers handle data for us, which Google doesn't count as sharing. Once the wallet is on (`wallet.md`, version 1.4), add **Other financial info** (the wallet balance) for App functionality, and answer Google's financial features form.

When bills go on sale (`bills.md`), "other info" also covers smartcard numbers and JAMB profile codes, the reviewer's note must list what is sold, and the Financial features answer needs another look.

These must say the same as `/privacy` and the App Store answers. Change all three together.

## Note for the reviewer
> ENA Point sells physical energy products (batteries, portable power stations, solar), so payments use Stripe or Paystack and not Google Play's billing. Nothing digital is sold. An account is optional and nothing is hidden behind it. Orders are real, so please stop at the payment page.
