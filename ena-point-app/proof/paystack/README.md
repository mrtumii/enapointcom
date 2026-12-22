# Paystack for naira: what was tested (2026-12-22)

Tested with a fake Paystack, Stripe and email service and an in-memory copy of the real database. **No request reached the real Paystack.** Run it again with `npm test`.

| Check | Result |
|---|---|
| Price comes from our catalogue, not the browser | Pass |
| Missing address, bad email or bad phone stops before payment | Pass |
| Double tap on Pay opens one payment page | Pass |
| Webhook twice plus the return page: one order, one receipt, stock taken once | Pass |
| Still paying, or a declined card followed by a good one: order is still completed | Pass |
| Wrong amount or wrong currency isn't accepted | Pass |
| Bad, old (over 5 minutes) or wrong-scheme webhook signature is refused | Pass |
| Paystack unreachable: we ask for a retry, and the retry completes the order | Pass |
| Meter top-up paid with Paystack sends a receipt | Pass |
| Live site: test key ignored, units stay blocked until the meter link is ready | Pass |
| Dollar orders still go to Stripe | Pass |
| 360 x 800 on slow 3G: form fits, no errors | Pass (screenshots 1 to 4) |
| Form in French and Arabic | Pass (text checked, not by a native speaker) |
| Real Paystack test payment by card, transfer and USSD | **Not tested**, needs a test key |
| Units reaching a real meter | **Not tested** |
