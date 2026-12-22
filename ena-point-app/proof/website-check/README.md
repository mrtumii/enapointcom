# Website check and "Get help", 2026-12-22

Run on a local copy with an in-memory database, fake payments and one made-up meter. No real payment or meter was used.

| Check | Before (live site) | After (local copy) | Result |
|---|---|---|---|
| 23 pages at 320, 360, 390, 768, 1024 and 1440 px: sideways scrolling | none | none | Pass |
| Check a meter, for a meter that has reported | "Couldn't reach the meter service" | 84.6 kWh, Online, just now | Pass |
| Page jump while the shop loads (aim: under 0.1) | 0.201 | 0.000 | Pass |
| Fields that make an iPhone zoom in, shop and products | 13 on each page | none | Pass |
| Buttons and links under 40 px high on phones, main site pages | chips 38, menu 37, footer links 20 | none on the main pages. Small items remain on the partner setup page and Founding 50 | Pass, two pages left |
| Get help on a units receipt | an email link | case number on screen, saved for staff | Pass |
| The same help request sent twice | not applicable | one case, one email each | Pass |

The "before" speed and jump were measured on the live site and the "after" on a local copy, so load times can't be compared. The jump can.

- `test/meter-live.test.mjs` fails on the old meter code and passes on the new.
- `npm test`: 21 passed, 0 failed.

Not tested: a real email arriving, a real meter, a real iPhone.

Screenshots at 360 px: `1-check-a-meter.png`, `2-get-help.png`, `3-case-number.png`, `4-shop-help.png`.
