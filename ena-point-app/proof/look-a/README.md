# Look A, version 1.1: proof (2026-12-25)

`screens.jpg` shows the real app on a fake server, with made-up buyers. Run `npm test` in `ena-point-app/ios` to repeat the checks.

| Check | Result |
|---|---|
| Choose an amount, add a meter, pay, get the token | Pass |
| Next time: one tap from opening the app to the price | Pass |
| ₦7500.00 is read as ₦7,500, never ₦750,000 | Pass |
| A balance arriving while the amount is typed doesn't lose it | Pass |
| A double tap makes one order | Pass |
| Wrong meter, wrong amount, no signal: explained, nothing charged | Pass |
| Tapping another amount, meter or page while the price loads can't change what is paid | Pass, after a fix |
| The app opens on the meter paid for last; a removed meter stays away | Pass, after a fix |
| Products show sizes and prices, and nothing starts a checkout | Pass |
| A product order made in 1.0 is still there, with help | Pass |
| With nothing on sale, the app opens on the products and offers no payment | Pass |
| No sideways scroll and no button under 44 px at 320 x 568 | Pass |

Not checked: a real payment, a real meter, a real iPhone. The opening picture and the dark clock on white need a look in TestFlight.
