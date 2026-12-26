# wallet.md: the wallet

Asked for and planned with the owner on 2026-12-26. **Off, and it stays off until a Nigerian lawyer and Paystack have both said yes in writing.** Holding customers' money may need a Central Bank licence. It needs accounts (`accounts.md`) and VTpass (`disco.md`).

Nobody ever needs a wallet. Card, transfer and USSD stay on every payment page (complaint 5), and everything in a wallet can be taken out.

## How it works
1. Someone signed in adds ₦1,000 to ₦20,000 on Paystack's page. The balance grows only when Paystack's own API says it was paid.
2. The last page before paying shows "Pay from wallet" when the balance covers the price. It pays for Disco tokens and bills, not for ENA's own meter units.
3. "Send it back to me" sends the whole balance back to the payments it came from. It needs a fresh email code, and **the owner approves each one** on the staff page.

## The rules
- **The money log** (`wallet_entries`) has one line for each change, and the database refuses to change or delete a line. A trigger adds each line to the balance in the same step, and a balance can't go below zero. Each event has its own key, so hearing about it twice counts once.
- **Limits:** a wallet takes ₦50,000 at most, and ₦50,000 at most in one day. An open payment page counts for an hour. Pages paid later than that, and refunds, can take it above the limit; the money is still the customer's.
- **One tap, one payment.** The app gives each purchase a number and keeps it until the server has answered. The same number can't pay twice, and after "nothing was taken" it can never pay. If the answer never came, the app finds out what happened before it pays for anything else.
- **What was shown is what is paid.** If the price changed, nothing is taken.
- **Refunds:** for a purchase paid from the wallet, "Approve refund" puts the money back in the wallet. For a card purchase made while signed in, the customer can choose the wallet while the refund waits. A person still approves both. Before the wallet gets a card payment's money, Paystack is asked whether the card was already paid back. A disputed payment is never refunded by the site.
- **Withdrawals** leave the balance at once and wait. Approving sends part of a payment back through Paystack, never more than that payment put in. If Paystack's answer is lost, the hourly job looks for the refund by its note and never sends it again. "Put it back" works only when Paystack has no such refund, and an hour after a lost answer at the earliest.
- **Frozen:** a dispute on a payment that filled a wallet, a refund of it made in Paystack by hand, or a balance that doesn't match its log stops everything leaving that wallet until staff unfreeze it. Staff are emailed. When a payment really went back to the customer's bank, staff take it out of the frozen wallet first, then unfreeze it. If the bank decides for ENA, staff say so there and the payment stays. A withdrawal of a disputed payment can't be approved. The page offers only what Paystack says went back, or all that is left of a disputed payment, and waits until everything bought from that wallet is delivered or refunded. Money that was already spent before a dispute is ENA's loss.
- **Test and real money** are kept in separate wallets.
- **Deleting an account** waits until the wallet is empty and nothing is on its way. The money log stays, like other payment records.
- **Switching it off** stops adding and spending. Seeing the balance and taking money out still work.

Paystack takes back money from ENA's Paystack balance and keeps its own fee, so each withdrawal costs ENA the fee of the original payment. Paystack refunds a payment for up to a year after it was made; older money would need a bank transfer by hand.

Code: `netlify/lib/ledger.mts` (the only code that writes the log), `wallet.mts`, `buyer.mts`, `netlify/functions/wallet.mts`, `admin-wallet.mts`, `wallet-check.mts`. Tests: `test/wallet.test.mjs`, and "wallet" in `ios/test/app.test.mjs` and `ios/test/site-bills.test.mjs`.

## Turning it on (owner)
1. Get two answers in writing. From a Nigerian lawyer: may ENA hold customers' money for later purchases, up to ₦50,000 each, and what licence does that need? From Paystack: may ENA's account take wallet top-ups, and send part of a payment back when a customer withdraws?
2. Put the customers' money aside. The staff page says how much they hold in total; that much must always be there to pay out.
3. In Netlify set `WALLET_APPROVED` to where those answers are kept, such as "letters of 3 Feb 2027", and `WALLET` to `on`. Deploy again.
4. Try it with your own money: add ₦1,000, buy airtime with it, take the rest out and approve it.
5. Send app version 1.4 (`growth/store-page.md`, `growth/play-page.md`).

To turn it off, delete `WALLET` and deploy again.

## Not tried yet
Paystack's real refund list: we count on it giving back our note (`merchant_note`), as its documentation shows. Step 4 proves it.
