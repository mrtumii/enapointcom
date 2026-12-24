# Electricity and bills on the website, 2026-12-24

Run with `npm test` in `ena-point-app/ios` (`site-bills.test.mjs`). The website's real pages ran against its real functions, with a fake Paystack and VTpass, at 360 x 800. Names, meters and prices in the pictures are made up.

| Check | Result |
|---|---|
| Nothing on sale: `/bills` says so and the home page doesn't change | Pass |
| On sale: the services are on the first screen of the home page, on a phone and a computer, and only the kinds on sale | Pass |
| Electricity: name checked, paid, token shown | Pass |
| Airtime: wrong number caught, a double tap makes one order | Pass |
| Data: plan found, Back keeps what was typed, charged at the plan's price | Pass |
| TV: name shown, renewed at its own price | Pass |
| Spectranet and WAEC PINs shown | Pass |
| Never delivered: the page says the refund waits for approval, then that it is on its way, then that it went | Pass |
| Aba and Kano refused on the live site until `DISCO_PROVEN` names them | Pass |

Not tested here: real Paystack, a real phone, slow 3G.
