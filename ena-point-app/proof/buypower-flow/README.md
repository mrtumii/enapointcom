# BuyPower-style buying and Disco tokens, 2026-12-22

A phone-sized browser (360 x 800) against a local copy, with a fake Paystack and a fake VTpass. No real payment, token or meter was used.

| Check | Result |
|---|---|
| ENA meter: enter, review, pay, receipt | Pass |
| "Change something" goes back with the details kept | Pass |
| Saved meter fills the form; "Forget everything" clears the phone | Pass |
| Unknown meter is refused before payment | Pass |
| Disco company list is hidden while Disco sales are off | Pass |
| Disco: enter, review, pay, 20-digit token on the receipt | Pass |
| Double tap on Pay sends one request | Pass |
| Supplier's answer is lost: the token still arrives, and only one is bought | Pass |
| Supplier refuses: staff told, tried again later | Pass (test) |
| Supplier wallet too low: no payment page opens | Pass (test) |
| Test money never buys a real token | Pass (test) |
| English, French and Arabic: no sideways scrolling | Pass |

`npm test`: 29 passed, 0 failed.
Not tested: real Paystack, real VTpass (not even its sandbox), a real meter, a real iPhone.
