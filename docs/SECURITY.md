# SECURITY.md: how money, access and customers are protected

For the website, both apps and the meter service. Written 2026-12-24 from the code.
**This repository is public.** Never write a key, a password, a customer's details or an open weakness here. Tell the owner privately instead.
To report a problem: info@enapoint.com.

## 1. What we protect, in order
1. Customers' money, and what they paid for
2. Meters: nobody else may switch one off or add free units
3. Customers' details
4. The keys that open Paystack, Stripe, VTpass, the meter service, Netlify, Apple and Google
5. The site and apps being up

## 2. Five rules that are never relaxed
1. **The server decides.** Price, fee, amount, stock and "paid" are worked out on the server. Whatever a browser or app sends is a request, not a fact.
2. **Only the payment company can say "paid".** Reaching a success page proves nothing.
3. **One payment, one delivery.** Repeats, double taps and late messages must change nothing.
4. **An unknown answer is not a "no".** Ask the supplier what happened. Never buy again to find out.
5. **If we can't deliver, we don't charge.**

## 3. How a payment is protected
| Step | Protection | Where |
|---|---|---|
| Start | Amount built on the server; a pending order is saved first; random reference | `payments-initialize`, `shop-checkout`, `disco-initialize` |
| Pay | Card details are typed on Paystack's or Stripe's page. ENA never sees them | Provider |
| The provider tells us | Signature checked over the raw message, and refused if wrong or older than 300 seconds. For Paystack the time check needs `PAYSTACK_WEBHOOK_SECRET`, so always set it | `payments-webhook`, `stripe-webhook` |
| Check | Paystack is asked again, and amount, currency and reference must match our order. Stripe's signed session must match the order's session, amount and currency | `netlify/lib/fulfil.mts` |
| Settle | One conditional database update, so only the first caller wins | `settle`, `complete`, `settleDisco` |
| Deliver | Disco: request number saved before buying, and an unanswered purchase is only asked about. ENA meters: the order reference makes a repeat harmless | `netlify/lib/disco.mts`, `netlify/lib/payments.mts` |

- A Paystack order is never closed because Paystack says "abandoned" or "failed": the same reference can still be paid.
- When we can't check a payment, answer the webhook with an error so the provider tries again.
- Never depend on the webhook alone: `payments-sweep` asks the provider about unpaid orders for three days.
- **Test and real never mix.** Live Paystack, VTpass and shop Stripe keys work only on the live site, test keys only elsewhere, and an order paid with test money never gets a real token. Founding 50 uses its own Stripe key without this check, so set only a test key outside Production.
- **A refund is money leaving, so it has the same care as a payment:** only after the supplier confirms nothing was sold **and the owner approves that refund**, never more than was paid, and once. Each order has one refund reference, and an order being refunded can't be bought again.
- Amounts are whole numbers of kobo or cents.

## 4. Who can do what
| Who | How | Can |
|---|---|---|
| Customer | No login; holds the order reference | See that order's status, amount, meter number and token; ask for help |
| Anyone with a meter number | None | See its status, tariff, balance, use and last report. **Never** the owner's contact details; part of the name only before a payment |
| Staff | Console password, then a signed cookie for 12 hours that page scripts can't read | Everything in the console, and with PR 35 approving refunds. So the password can move money: only the owner, or someone the owner trusts with refunds, should have it |
| Partner | API key with "read" or "write", which can be cancelled | Meters, units sold and readings. Not messages, applications or keys |
| Meter gateway | Its own MQTT login | Its own meters only |
| Agents (Claude) | Test keys at most | Draft. Never merge, publish, refund, message customers or change live settings |

An order link shows a token, so treat a reference like a receipt: random, long, and never listed in public.

## 5. Keys and passwords
- They live **only** in Netlify, in GitHub's secrets (app signing) and in `.env` on the meter server. Never in code, chat, screenshots, logs or the apps.
- Anything inside an app can be read by anyone who downloads it. The apps hold no key at all.
- Partner keys are stored only as a fingerprint (SHA-256) and shown once.
- Set each key for the right place: **Production** or **Deploy Previews**, never "all".
- The console password is long, random and used nowhere else. Set `ENA_SESSION_SECRET` as well.
- `SECRETS_SCAN_OMIT_KEYS` in `netlify.toml` should become empty. Every name on it is a value Netlify can't watch for.

| Setting | For |
|---|---|
| `PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_SECRET` | Naira payments |
| `ENA_STRIPE_SECRET_KEY`, `ENA_STRIPE_WEBHOOK_SECRET` | Shop payments |
| `STRIPE_SECRET_KEY` | Founding 50 dollar and pound payments |
| `VTPASS_API_KEY`, `VTPASS_PUBLIC_KEY`, `VTPASS_SECRET_KEY`, `VTPASS_LIVE`, `DISCO_FEE_NAIRA` | Disco tokens |
| `ENA_METER_BACKEND_URL`, `ENA_METER_BACKEND_KEY` | Units for ENA meters |
| `ENA_ADMIN_PASSWORD`, `ENA_SESSION_SECRET` | Staff console |
| `RESEND_API_KEY`, `RESEND_FROM`, `RESEND_REPLY_TO` | Email |
| `ACREL_*`, `MQTT_*` | Meter readings and control through Acrel |
| `ENA_SOUNDBOX_*` | "Payment received" announcements |

**If a key may have leaked:** 1. make a new one at the provider and cancel the old one, 2. save it in Netlify, 3. publish again, 4. check the provider's records for payments you don't know, 5. write down what happened. Deleting it from the code is not enough.

## 6. Website and app protection
**Website** (`netlify.toml`)
- Pages run scripts from our own site only. No outside scripts, and no script written inside a page.
- HTTPS only, no showing our pages inside other sites, and API answers are never cached.
- Text from people is escaped before it is shown, and database values are always passed as parameters.
- A new public form or API gets a **rate limit** and length limits. Copy it from `netlify/functions/help.mts`. When you change an older one without a limit, add it.

**Apps**
- Same script rule, HTTPS only, and payment pages open only on Paystack, Stripe or enapoint.com (`payUrl` in `native.js`).
- Only the internet, and notifications if the customer wants reminders. No location, contacts, camera or tracking.
- Android doesn't copy the app's data to the cloud or a new phone.
- Checks on every app pull request fail if a key pattern is found in the app.
- The App Store and Google Play signing keys belong to ENA alone. Never share one with another app.

**Meter service**
- Connections are encrypted, passwords are random and made on the server, and a gateway can't touch another gateway's meters.
- Backed up every day and kept 14 days, on the same server. Keep a copy somewhere else too.

## 7. The owner's routine
**Now, once**
- [ ] Two-step sign-in on Paystack, Stripe, VTpass, Netlify, GitHub, Hostinger, Apple and Google
- [ ] Protect the `main` branch in GitHub, so nothing goes live without a pull request
- [ ] Check that every password and key follows section 5

**Every morning:** any order paid but not delivered? Any refund waiting for your approval?
**Every week:** failed webhooks in Paystack and Stripe, the VTpass balance, and the console's stuck orders.
**Every three months, and when someone leaves:** replace the Paystack, Stripe, VTpass and console secrets, and cancel unused partner keys.

**If money or data looks wrong:** switch off the sale first (remove that key in Netlify and publish again), keep the records, find the affected orders, then tell customers. For personal data, follow [DATA](DATA.md#9-if-data-is-lost-or-seen-by-the-wrong-person).

## 8. Checklist for a change that touches money or access
- [ ] The amount comes from the server, and a changed price or meter in the request is refused
- [ ] The same webhook sent twice, late, or with a wrong signature changes nothing
- [ ] A double tap makes one order
- [ ] The provider or supplier not answering leads to "Waiting", not a second purchase
- [ ] Test keys can't reach live, and live keys can't reach a preview
- [ ] The answer to a stranger shows no name, phone, email or address
- [ ] New public address: rate limit and length limits
- [ ] No key, token or customer detail in the logs
- [ ] A test for each of these that applies, and `npm test` passes

Run `npm test` before you open a pull request, and never merge one with a failed check on GitHub.
