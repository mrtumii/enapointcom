# Electricity fee in bands, 2026-12-26

Pretend Paystack, VTpass and meters. No real payment was made.

| Check | Result |
|---|---|
| At both edges of all 7 bands, the review step, Paystack's amount and the saved order agree | Pass, `test/disco.test.mjs` |
| No token from ₦1,000 to ₦200,000 loses money at VTpass's published commissions, all 12 companies | Pass, same file |
| A made-up fee sent by the browser is ignored | Pass, same file |
| The fee changes while someone is on the review step: no payment page opens, and they are told to look again | Pass, same file |
| A refund returns the whole payment, fee included | Pass, `test/refund.test.mjs` |
| Website, 360 and 1280 wide: ₦1,000, 2,000, 2,001, 5,000, 10,000, 20,000, 35,000, 60,000 and 200,000 show the right fee and total | Pass |
| Website: ₦200,001, letters and an empty box show no fee, and no script error | Pass |
| App: the Pay button shows the total with the new fee | Pass, `ios/test/app.test.mjs` |

Picture: `review-35000.png`, the website's review step on a phone.
Not tested: a real payment, and ENA's commission rates in the live VTpass account.
