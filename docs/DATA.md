# DATA.md: what we store, where, and why

For the website, both apps and the meter service. Written 2026-12-24 from the code.
What customers are told is on <https://www.enapoint.com/privacy>. **If this file and that page differ, one of them is wrong: fix it before the next release.**

## 1. Principles
1. **Collect only what delivers the order.** If a field isn't needed to supply, send a receipt or answer, don't ask.
2. **Stay on the phone when you can.** Saved meters, details and order lists aren't sent to us as a profile.
3. **Never hold card details.** Paystack and Stripe do.
4. **Say it first.** A new kind of data or a new outside company goes on `/privacy` and in the store answers before it goes live.
5. **A record of money is never edited or deleted to tidy up.** Correct it with a new entry.

## 2. Where data lives
| Place | Holds | Managed by |
|---|---|---|
| Main database (Netlify, PostgreSQL) | Orders, meters, messages, readings | `netlify/database/migrations/` |
| File store (Netlify Blobs) | Stock lists staff upload | `netlify/functions/stock.mts` |
| Meter service database (own server) | Each ENA meter's credit, energy and commands | `services/ena-meter-backend/db/schema.sql` |
| The customer's phone or browser | Saved meters, contact details, order list, language and currency | The customer |

## 3. The main database
"Personal" means it can point to a person.

| Table | What for | Personal? |
|---|---|---|
| `orders` | Every purchase: reference, amount, status, email, phone, meter; delivery address and Disco token inside `metadata` | **Yes** |
| `payment_events` | History of what each payment did. Added to, never changed | Linked to an order |
| `stripe_events` | Stripe messages already handled, so none counts twice | No |
| `vend_tokens` | Units owed or sent to an ENA meter, one row per order. The `token` column is an internal number **no meter accepts** | Meter number |
| `meters` | Registered meters: holder, email, phone, address, tariff, status | **Yes** |
| `meter_telemetry`, `meter_readings` | Last reading, and history | Meter number. Use shows when someone is home |
| `meter_events`, `meter_commands` | Alarms, and who switched or topped up what | Meter number |
| `founding50_reservations` | Home system reservations: name, contact, address, plan | **Yes** |
| `contact_messages` | Messages and help cases | **Yes** |
| `grid_requests`, `partner_applications` | Business enquiries | **Yes** |
| `api_keys` | Partner keys, as a fingerprint only | No |
| `products`, `product_updates`, `stock_items`, `stock_uploads` | Catalogue and stock | No |
| `devices` | Sample devices in the console | No |
| `soundbox_announcements` | "Payment received" messages for the office speaker | Meter number |
| `webhook_endpoints` | Planned, not used | No |

**Prices customers pay come from `netlify/lib/shop.json`, not the `products` table.** Change the price there, or the page and the charge will differ.

## 4. Rules that keep the data right
- **Money is whole kobo or cents**, energy is whole thousandths of a kWh. No decimals in the website's database.
- `orders.reference` is unique, and an order has at most one row in `vend_tokens`. Never remove these limits.
- An order moves `pending` → `processing` (sometimes) → `paid`, or to `failed` or `expired`. Nothing moves back from `paid`.
- A Disco order also moves `queued` → `buying` → `delivered`, or `stuck` when a person must look. With PR 35, money going back moves `refund-due` (waiting for approval) → `refunding` → `refunded`.
- **Paid and delivered are two different facts.** Never use one to guess the other.
- For ENA meters on the meter service, **its** balance is the true one. The website's copy is only for display.
- In the meter service, every change of credit is a line in `ledger`. Never set a balance directly.
- Times are stored in UTC and shown in the customer's local time.
- `amount_kobo` holds cents when `currency` is USD. Always read the two together; never add naira and dollars.

**Changing the database:** add a new dated migration; never edit one that has run. Add first, move the code over, and remove only later, because the live site and old apps use the same tables. Take a backup before anything that deletes.

## 5. Who receives what
| Company | Gets | When |
|---|---|---|
| Paystack | Email, amount, reference; meter number and phone for units; name, phone and address for Founding 50 | Naira payment |
| Stripe | What the buyer types on its page; order reference; meter number, email and phone for units; name, phone and address for Founding 50 | Card payment |
| VTpass | Meter number, phone, amount | Disco tokens, only when switched on |
| Resend | Email address and the receipt or help text | Every email |
| Acrel | Meter and gateway serials | Reading or switching a meter |
| Netlify, Hostinger | They run our servers | Always |
| Google Fonts | IP address | Website pages only, not the apps |

No advertising, analytics or tracking company receives anything, and we never sell data. VTpass must be on `/privacy` **before** Disco sales open; the wording is in PR 35.

## 6. How long we keep it
| Data | Kept | How |
|---|---|---|
| Meter reading history on the website | 90 days | Deleted automatically every hour |
| Meter service backups | 14 days | Deleted automatically |
| Meter service readings | No limit set | `[ASK OWNER: 90 days here too?]` |
| Orders and payments | As long as accounting law requires | By hand. `[ASK OWNER: number of years, from an accountant]` |
| Registered meters | While the meter is in service | By hand |
| Messages, enquiries, applications | While needed to help | By hand. `[ASK OWNER: 2 years?]` |
| On the customer's phone | Until they clear it or delete the app; the app keeps its last 200 orders | The customer |

## 7. The four places that must agree
Change all four in the same pull request:
1. `site/pages/privacy.html`
2. `ena-point-app/ios/ios/App/App/PrivacyInfo.xcprivacy`
3. App Store privacy answers: `ena-point-app/growth/store-page.md`
4. Google Play data safety answers: `ena-point-app/growth/play-page.md`

Today the apps declare: name, email, phone, address, purchase history, customer support messages and meter number. All are linked to the person, used only to run the service, and **not** used for tracking. The owner then copies 3 and 4 into Apple's and Google's websites.

## 8. When a customer asks
Requests come to info@enapoint.com or through "Ask us to delete my data" in the app. We promise a reply within one working day.

1. **Check it is them:** reply to the email on the order or meter. Never send details to a new address.
2. **Find** them by email, phone, meter number and reference in every table marked **Yes** above, in the meter service, and in Paystack, Stripe and Resend.
3. **Delete** messages, enquiries and unused registrations. **Keep** payment records the law requires, and say so.
4. **Write down** the date, what was done and what was kept.

This is done by hand; there is no delete button in the console. A request sent from the app appears in the console's messages but sends no email to staff, so **check the messages every working day**.

## 9. If data is lost or seen by the wrong person
1. Stop it: switch off the page or cancel the key.
2. Tell the owner at once, with the time and what was seen.
3. Keep the records. Don't clean up first.
4. Get legal advice the same day. The Nigeria Data Protection Act 2023 can require the regulator (the Nigeria Data Protection Commission) to be told within 72 hours, and customers too when the risk to them is high.
5. Write down what happened and add a rule or test so it can't repeat.

## 10. Never
- Real customer data in tests, screenshots, pull requests, store pictures or this public repository
- Names, phones, emails, addresses or tokens in logs
- A customer's data pasted into an outside tool, AI tools included, without the owner's approval
- The live database copied to a laptop or a test site

## 11. Known gaps
- `/privacy` doesn't yet mention Founding 50 reservations, station enquiries or partner applications.
- Deleting a customer's data is by hand, and the times marked `[ASK OWNER]` aren't set.
