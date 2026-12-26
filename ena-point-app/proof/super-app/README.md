# Super app screens, 2026-12-24

Run with `npm test` at the root and in `ena-point-app/ios`. The app's real screens ran against the website's real functions, with a fake Paystack and VTpass, at 360 x 800. Names, meters, plans and prices in the pictures are made up.

| Check | Result |
|---|---|
| Disco token: company never guessed, token shown and copied, "Buy again" starts filled in | Pass |
| Airtime: network guessed from the number and changeable, double tap makes one order and one sale | Pass |
| Data: plan and price from the server, filter by length, last plan first | Pass |
| TV: decoder name, renewal at its own price, wrong number and no signal explained | Pass |
| Exam PIN shown, emailed and still in Orders after closing the app | Pass |
| Supplier's answer lost or pending: asked again, never bought twice | Pass |
| Price moved since the review page, or our wallet too low: no payment page opens | Pass |
| Version 1.0 shows none of this, even when the website sells it | Pass |
| No sideways scroll at 320 px; every control at least 44 px tall | Pass |

Not tested here: real Paystack, a real phone, slow 3G.
