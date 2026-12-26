# PRODUCT.md: what ENA is and what must always work

One of four files that protect the website (www.enapoint.com) and the ENA Point apps (iPhone and Android):
**PRODUCT** (what we promise), [DESIGN](DESIGN.md) (how it looks and behaves), [SECURITY](SECURITY.md) (how money and access are protected), [DATA](DATA.md) (what we store and why).

Read the one that covers your change before you start. If a change breaks a rule here, stop and ask the owner.
Written 2026-12-24 from the code and the live site. Working rules for agents are in `ena-point-app/AGENTS.md`; company facts are in `ena-point-app/facts.md`. Lines marked `[ASK OWNER]` are not decided.

## 1. The product in one paragraph
People in Nigeria pay for electricity and get nothing, get it late, or can't reach anyone. ENA sells power (units, bills, batteries, solar) and always shows what happened to the money. No account, no wallet, no silent "pending".

## 2. The promises
Each answers a complaint in `ena-point-app/complaints.md`. They outrank every new feature.

| # | Promise | What it means in the product |
|---|---|---|
| 1 | Paid means delivered, or clearly waiting | Every order shows a true status and a reference. "Delivered" appears only after the supplier or meter service confirms it |
| 2 | Nothing stands between you and buying | No account, password or code. Works on a 360 px phone with a weak signal |
| 3 | A person can always be reached | "Get help" on an order gives a case number straight away. Reply within one working day |
| 4 | No speed we haven't measured | Never write "instant" or "in seconds" until delivery has been timed on real purchases |
| 5 | Your money is never trapped | Pay for the thing itself. No wallet to fund. If a token or unit is never delivered, the money goes back to the customer |

## 3. What is on sale
**The server decides, not this file and not the app.** Open <https://www.enapoint.com/api/shop> to see the truth right now.

| Product | Status on 2026-12-24 | What switches it on |
|---|---|---|
| Batteries, portable power, flexible panel | Listed for sale, in naira and dollars. The live Stripe key was found to be wrong on 24 December, so payment must be proven again (PR 36) | A working Stripe or Paystack key |
| Solar roof tiles, building solar | By quote | Not sold online |
| Units for ENA meters | Off (`topups.provider` is `none`) | The meter service connected, after one real meter has been topped up |
| Disco electricity tokens | Built, off (`discos` is `null`) | Live Paystack, live VTpass, a fee, and VTpass's written confirmation. `ena-point-app/disco.md` |
| Airtime, data, TV, internet, exam PINs | Not in `main` yet: PR 35 | PR 35 merged, then `BILLS_FEES`. Its `bills.md` has the steps |
| Stations, "Join the grid" | Information only on the website | Never sold or promoted in the apps |

Order of importance, set by the owner: **Disco units and bills first**, because they earn soonest. Then ENA meters and units, then batteries and solar.

## 4. The journeys that may never break
Try these after any change that touches them.

1. **Buy a product:** pick a size, see the full price, pay, see "Paid" and an order number.
2. **Buy electricity (when on):** company, meter, amount. See part of the owner's name, the fee and the total **before** paying. Pay. See the token, or "Waiting".
3. **Come back later:** close the page during payment, open it again, find the same order and its true status.
4. **Check a meter:** see the last balance and when it was reported, or a plain reason why not.
5. **Get help:** one message, one case number, no second payment.

If we already know we can't deliver, we refuse **before** the payment page opens.

**When a token or unit is never delivered** (owner, 2026-12-24): the customer's money is returned to them or kept for them in a wallet. ENA has no wallet today, so it is **returned the way they paid**.
- Refund only when the supplier confirms nothing was sold. Otherwise the customer could get both. No answer means keep asking, never refund.
- **The owner approves each refund before any money leaves** (owner, 2026-12-24). No refund goes out by itself.
- The refund is the whole payment, our fee included, and is made once.
- **Disco tokens and bills:** PR 35 brings the approval step: "Approve refund" in the staff console, under Tokens and bills. The customer sees "Your refund is waiting for approval". Until it is live, and always for ENA meter units, the owner makes the refund in Paystack or Stripe.
- While a refund waits for approval, the customer sees that nothing was delivered and that their money is safe. Never say "refunded" before it has been sent.
- Agents never approve or make a refund.
- If a wallet is ever built, the customer chooses it, and can withdraw the money to a bank at any time.
- This is for undelivered electricity and bills. Products are still replaced, not refunded.

## 5. One product, three platforms
| | Website | iPhone | Android |
|---|---|---|---|
| Runs on | Current phone and desktop browsers, from 320 px wide | iOS 15 and later, iPhone only, upright | Android 7 (API 24) and later, with WebView 89 or newer |
| Source | `site/pages/` built into `public/` | `ena-point-app/ios/` | `ena-point-app/android/`, using the same screens as the iPhone (`ena-point-app/ios/web/`) |
| Prices, stock and orders | `netlify/functions/` | The same | The same |
| Goes live when | A pull request is merged to `main` | The owner submits a build and Apple approves | The owner uploads a build and Google approves |

What follows from this:
- **A website change reaches the apps at once; an app change takes days.** Keep prices, products and on/off switches on the server.
- **Old app versions keep working.** Never remove or rename an API field or address the apps use: `/api/shop`, `/api/shop/checkout`, `/api/payments/*`, `/api/disco/initialize`, `/api/meters/*`, `/api/contact`, `/api/help`. Add new ones beside them.
- One screen change covers both apps, so test it on both.

## 6. App Store and Google Play
Rejection stops everybody, so these are product rules.

- **Say everything to the reviewer.** An app may not start selling something the reviewer wasn't told about (Apple 2.3.1). Version 1.0 sells no electricity, whatever the website sells. The lock is `SELLS_UNITS` in `ena-point-app/ios/web/js/version.js`: turning it on needs a new version and new review notes.
- **Use Paystack or Stripe for things used outside the app**, as Apple requires (3.1.3(e)), and only for those. Anything digital used inside the app would need Apple's or Google's own payment, so we don't sell it.
- **The store page, screenshots and app must match.** No feature, price or speed that isn't in that build.
- **The same privacy answers everywhere**, including how long data is kept and how to have it deleted (Apple 5.1.1). See [DATA](DATA.md#7-the-four-places-that-must-agree).
- **The app must be useful by itself** (Apple 4.2): saved meters, kept orders and reminders, not only a website in a frame.
- Only the owner uploads or submits.

Status on 2026-12-24: Apple asked for more information about 1.0 (guideline 2.1), with no fault named. The owner's reply and video are pending. Google Play is waiting for the owner's account.

Store rules change. Read the current [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) and [Google Play policies](https://play.google.com/about/developer-content-policy/) before each submission.

## 7. Words we don't use yet
- "In seconds", "instant", "guaranteed".
- "Backup token" or "14-day offline queue": the old backup token was random digits no meter accepts.
- Any rating, review, customer number or saving we can't show the source of.
- That ENA is licensed or approved by NERC, CBN or a Disco. `[ASK OWNER: meter approval status]`

## 8. Before anything is released
- [ ] `npm test` passes here, and in `ena-point-app/ios` if a screen or API changed
- [ ] The five journeys were tried on a 360 px phone width
- [ ] The apps already in people's hands still work with this server
- [ ] Every new claim is in `facts.md`
- [ ] New data or a new outside company: [DATA](DATA.md) updated first
- [ ] Money, keys or access changed: the checklist in [SECURITY](SECURITY.md#8-checklist-for-a-change-that-touches-money-or-access) is done
- [ ] After release: buy one real item and check that it settles. A green test isn't a sale

## 9. Not decided
- `[ASK OWNER: support hours and WhatsApp number]`
- `[ASK OWNER: warranty for everything except batteries (5 years)]`
