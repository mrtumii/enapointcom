# iPhone app 1.0.0, 2026-12-22; new design 2026-12-23

Run with `npm test` in `ena-point-app/ios`. The app's real screens ran against the website's real functions, with a fake Paystack, supplier and meter service and a stand-in for the iPhone. Meters, names and orders in the pictures are made up.

Pictures `v1-*` are version 1.0. The numbered ones show buying units, which 1.0 leaves out.

| Check | Result |
|---|---|
| Buy units: name check, pay, wait, delivered, share, get a case number | Pass |
| A double tap on Pay makes one order | Pass |
| Paid, but the meter can't be reached: says waiting, never delivered | Pass |
| Orders are still there after closing the app | Pass |
| Units off: opens on the shop, and never offers or promises units | Pass |
| Version 1.0 doesn't sell units even when the website does | Pass |
| Product order through Stripe in naira and dollars, as the live site does today | Pass |
| Unknown meter, wrong amount, no signal: explained, no payment page opens | Pass |
| Disco token shows only once delivered | Pass |
| Naira product order with delivery details, amount set by the server | Pass |
| One battery card: the size chosen is the size and price that get ordered | Pass |
| Register a meter, write to us, clear the phone | Pass |
| Every screen looked at on 320, 402 and 440 px wide phones | Pass |
| 320 px wide: no sideways scroll, controls at least 44 px tall | Pass |

**Not tested:** a real iPhone, the real Paystack or Stripe page inside the app, a real meter.
