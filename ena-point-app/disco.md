# disco.md: selling Disco electricity tokens

Status, 2026-12-22: built and tested with a fake supplier. **Off** on the live site, and the site says nothing about it.
"Tokenize" is read here as prepaid meter tokens (the 20 digits you type into a meter), not crypto. `[ASK OWNER: confirm]`

## What we took from BuyPower
Read from its [help page](https://buypower.freshdesk.com/support/solutions/articles/71000000179-how-do-i-use-buypower-) and a [2019 walkthrough](https://www.dignited.com/48618/a-guide-to-purchasing-electricity-online-in-nigeria-with-buypower-ng). Its live buying screens could not be opened from here.

| BuyPower | Enapoint |
|---|---|
| Sign up with phone, name, email and password | No account (complaint 2) |
| Choose the state, enter meter and amount | Choose the company, enter meter and amount |
| Review page with name, address, meter and total | Review step with part of the name, meter, fee and total |
| Card, transfer or USSD | The same, through Paystack |
| Token by SMS, receipt by email, history in the account | Token on the page and by email, history on the customer's own phone |
| Details saved on the device | Saved only if the customer ticks the box, with a button to forget them |

## Resolving problems (complaints 1 and 4)
- We check our supplier wallet before payment. If it can't cover the token, no payment page opens.
- If the supplier refuses, the site tries again by itself and staff get an email.
- If the supplier's answer is lost, the site asks what happened. It never buys the same order twice.
- After an hour without an answer, a person is told to look at it, and the site keeps asking every half hour.

## When it can't be delivered (owner, 2026-12-24)
"Customer money would be in wallet or reverted back to customer if the token wasn't delivered." ENA has no wallet, so the money goes back to the way it was paid. This covers every VTpass service.
**The owner approves each refund.** When VTpass confirms nothing was sold, the owner gets an email, and the order waits at the top of the staff console, Tokens and bills, with an "Approve refund" button. Nothing is sent back before that. The customer sees that the refund is waiting for approval, and gets an email when it is sent.

| VTpass says | What the site does |
|---|---|
| Refused | Tries again after 2, 4, 8 and 16 minutes. After the fifth refusal it asks once more what happened, then asks the owner to approve a refund |
| Failed or reversed (016, 040), or never received (015) after 10 minutes | Counts as refused. After more than an hour, asks for approval instead of trying again |
| Nothing, "processing", or an error about our key or address | Never refunds and never buys again. Keeps asking |
| Delivered without a token | Never refunds. A person checks with VTpass |

- The refund is the whole payment, ENA's fee included. Paystack keeps its own charge, so each one costs ENA that charge ([Paystack](https://support.paystack.com/en/articles/2127106)). The customer has the money in 3 to 10 working days.
- It is made once: each order has one refund reference, which Paystack accepts only once, and the site asks what was already sent back before it sends anything.
- Paystack pays refunds from the next payout or the balance. If there is too little, staff get one email, the console shows "Refund: finish it in Paystack", and the site tries that approved refund again every hour.
- If Paystack needs the customer's bank details, or the refund fails, staff finish it in Paystack. The order updates by itself. A refund staff make there also stops the purchase.
- The Paystack webhook already set up for payments brings the refund news too. Nothing more to switch on.

## Supplier
| | VTpass (built) | BuyPower API | Flutterwave Bills |
|---|---|---|---|
| Start | [Sandbox account](https://sandbox.vtpass.com/register), free | [Letter of intent](https://blog.buypower.ng/buypowers-api-and-how-it-benefits-your-business) | Flutterwave account with KYC |
| Discos | 12 | Not checked | 10; [its page](https://developer.flutterwave.com/v3.0/docs/bill-payment) lists Port Harcourt and Yola as postpaid only |
| Money | Prepaid wallet | Prepaid balance | Prepaid balance |
| Commission | Samples show 0.6% to 2% | Not published | Not published |

VTpass is first because its documentation and test system are open to anyone.

## The rule that matters
NERC's May 2025 guidelines let Discos collect only through providers with a CBN licence or permit, a NIBSS connection and clean taxes, and the agreements need NERC approval ([Legit](https://www.legit.ng/business-economy/energy/1657398-nerc-issues-guidelines-discos-electricity-bill-collection-cash-payment/), [The Whistler](https://thewhistler.ng/nerc-rolls-out-new-guidelines-on-electricity-bill-collections/)). States that run their own electricity market may have other rules. This is from news reports, not legal advice.
**Before selling:** get the supplier to confirm in writing that its licence covers ENA reselling on our own website, in which states, and what ENA must hold itself.

Airtime, data, TV, internet and exam PINs use the same supplier and the same steps: see `bills.md`.

## Switching it on (owner)
1. Open a VTpass sandbox account. In its profile, tick the electricity companies under Product Settings (all are off at first), then make keys under API Keys with the type "API keys". The live account needs the same two steps.
2. In Netlify, for Deploy Previews only: `VTPASS_API_KEY`, `VTPASS_SECRET_KEY`, `VTPASS_PUBLIC_KEY`, `DISCO_FEE_NAIRA`, with the Paystack test key. The fee is `100`, the amount on the smallest tokens; bigger ones add to it by band (owner, 2026-12-26, `pricing.md`). Then redeploy the preview, because it reads settings only when it is built. We test there.
   Open `/api/disco/selftest` on the preview to test VTpass without Paystack. "Invalid Credentials" means the keys or the "API Authentication Type" in VTpass need another look. A preview keeps the keys it was built with, so rebuild it after changing one.
   What VTpass's answers meant on 2026-12-24: a plain "Invalid Credentials." went away once "API Authentication Type" was "all"; code 087 means a wrong key; code 028 means the company isn't ticked under Product Settings. VTpass still finds the meter when a company isn't ticked and refuses only the purchase, so on the live account tick every company we list before switching on.
   Passed on 2026-12-24 at 06:23 UTC for Abuja Electric: pretend token delivered with 13.3 units, and the same token when asked about again. It took 10.4 seconds, and for up to about 50 minutes before that VTpass's sandbox gave no answer at all, so expect customers to wait at times. Code 019 means the same number or meter bought something less than about 30 seconds before. VTpass refuses that request for good and sells nothing, so the site tries again after 2 minutes. VTpass also went silent straight after 10 or more requests at once, twice; test a few at a time.
3. Get the written confirmation above. Open a VTpass live account, ask its support for API access, and fund the wallet.
   A live key does nothing on a preview, and a test key does nothing on the live site.
4. For Production: the live keys, `VTPASS_LIVE` = `true`, the fee, and the live Paystack key. Mark the keys secret.
5. Open the staff console, Disco tokens. Every line should be ready and it should say "On, real money". The same page shows the wallet and any order that needs a person.
6. Buy one ₦1,000 token for your own meter before telling anyone.

