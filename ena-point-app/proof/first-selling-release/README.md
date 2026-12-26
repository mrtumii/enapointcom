# First selling release, 2026-12-26

All with a pretend Paystack, VTpass and email. No real money, token or meter was used.

| Tried | Result |
|---|---|
| Paid, page closed, no webhook | Failed before (stayed "pending", no token). Now the token is bought and emailed, once |
| Signal lost on the receipt page | Failed before (stopped for good). Now it keeps asking and the token appears |
| Nonsense phone number | Failed before (payment page opened). Now refused before payment |
| Wrong amount paid | Failed before (nobody told). Now staff are emailed and the staff page shows it |
| Two jobs and the page at the same moment | One token |
| Supplier's answer lost, app closed and reopened | "Getting your token", then the token. One purchase |
| Supplier refuses five times | Refund waits for approval. Nothing sent before it |
| "Approve refund" pressed twice at once | One refund |
| Letters, ₦0, minus, ₦999,999,999, emoji, 5,000-letter email, wrong meter | Refused before any payment page |
| The live app, 1.0, against this server | 17 of 18 of its tests pass. The other one forces electricity sales on, which 1.0 can't do, and expects the old flat ₦100 fee |

Not tested: a real payment, a real token, a real refund, a real email, a real phone.
