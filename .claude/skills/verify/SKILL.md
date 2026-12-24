---
name: verify
description: "Check a change to the Enapoint website, checkout, ENA Point apps or meter service by running it and trying to break it. Use before asking the owner to merge any change to what customers see or pay, but not for docs or tests alone."
user-invocable: true
---

Run everything from the top of the repository. Never on www.enapoint.com, and never with a real key, card, token or meter.

1. **Build:** `npm ci && node site/build.mjs && npm run types && npm run package-check && npm test`
2. **Run what changed:**
   - Website or checkout: `node --no-warnings scripts/try-site.mjs`, then use http://localhost:4600 at 360 x 800 and at 1280 wide. The top of that file lists how to make a payment, a supplier or a meter fail.
   - App screens: `npm run preview` in `ena-point-app/ios`, then http://localhost:4599. Also `npm test` there.
   - Meter service: `npm test` in `services/ena-meter-backend`. Its meter is simulated.
3. **Try to break it.** First list the ways this change could leave a customer paid but with nothing, charged twice, or told something untrue. Then try each one, and these:
   - Odd or huge input: letters in a meter number, ₦0, minus one, ₦999,999,999, an emoji, a very long name
   - The same thing twice: double tap on Pay, reload the result page. A webhook sent twice, late or forged is tried in `npm test` only
   - Stopping halfway: leave the payment page, press Back, close the page and come back
   - Something else failing: card declined, `supplier=timeout`, `supplier=refused`, `paystack=down`, `meters=down`
   - The switch off: `sell=none` and `sell=products`. Nothing offers what isn't on sale
   - French and Arabic, if any words changed
4. **Say what you ran and what it showed:** the command or the steps, the result, and a screenshot of each screen that changed. List what you couldn't test. If it didn't build or start, give the error. Never write "tested" without the output.

A failure you find is fixed with a test that failed first. After the pull request is open, its test copy is at `https://deploy-preview-<number>--enapointcom.netlify.app`.
