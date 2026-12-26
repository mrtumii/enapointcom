# Buy a meter: proof, 2026-12-24

Checked in Chromium on a local copy of the site, with the live site's `/api/shop` answer. Not tried on a real phone.

| Check | Result |
|---|---|
| Home, metering and products in 3 languages, and the shop, at 320, 360, 390, 768, 1024, 1280, 1440 and 1920 px: no sideways scroll, no wrapped menu labels, no dead page links, no script errors | Pass |
| "Get a price" opens the contact form with the sales topic and the meter's name filled in (form not sent) | Pass |
| While `sellsDisco` is false, the 12 companies show "Coming soon" and no link leads to a purchase | Pass (test) |
| With `sellsDisco` true, "Coming soon" disappears in all 3 languages | Pass (test) |
