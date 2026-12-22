# Staff page for Disco tokens, 2026-12-22

Run on a local copy with a fake Paystack, a fake VTpass and made-up orders.

| Check | Result |
|---|---|
| Page and button need a staff sign-in | Pass (test) |
| Says what is missing and never shows a key | Pass (test) |
| "Check and try again" finds a token that was already sold | Pass (test) |
| It buys again only when nothing was sold, also when pressed twice | Pass (test) |
| 360 px and 1280 px: no sideways scrolling | Pass |

`npm test`: 32 passed, 0 failed. Not tested: the real VTpass, or its test system.
