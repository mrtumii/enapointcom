# invites.md: Refer & Earn

Approved by the owner on 2026-12-26: ₦100 off for each person. **Off until the owner turns it on.** It needs accounts (`accounts.md`), because a reward belongs to one. The friend needs no account.

## How it works
1. Someone signed in opens "Give ₦100, get ₦100" and shares their code.
2. A friend types it on the last page before paying, and pays ₦100 less on their first purchase.
3. Three days after that purchase is delivered, the inviter has ₦100 off. It comes off the next price by itself while they are signed in.

It is a discount on ENA's service charge, never money. There is no balance, nothing is paid out, and VTpass is paid the full amount. An order with a discount says so in `metadata.saving`, and its `service_charge_kobo` is what ENA really kept.

## The rules
- **What counts for a friend:** electricity or TV of ₦1,000 or more, with a service charge of ₦100 or more. The company confirms the meter or decoder first. The plan also named internet; it was left out because an internet account isn't confirmed that way.
- **Who is new:** nobody who paid for ENA units, electricity or TV before with the same meter or account number, phone number or inbox. A purchase whose money went back doesn't count.
- **Not yourself:** no discount when the friend's details match the inviter's email, saved meters or paid orders. Airtime or data bought for a friend doesn't make them the same person. The card is only known after paying, so one card for both stops the reward, not the friend's discount.
- **The reward** is decided by an hourly job, which first asks Paystack whether the payment still stands. When Paystack doesn't answer it waits.
- **Taken back:** a finished refund or a dispute removes a reward that wasn't used yet. One that was used is not charged again. A dispute the customer loses doesn't bring it back.
- **At most 20 in 30 days** for each person. Above that the friend still gets ₦100 off, and the inviter gets nothing for it.
- **Used once:** a reward is used when an order with it is paid. If that order is refunded, it comes back.
- **Three payment pages a day** for each discount. An unpaid page stays payable at Paystack, so more than one can be paid with the same discount. A reward can have at most about 10 unpaid pages in 30 days. A page that never opened doesn't count.
- **What was shown is what is paid.** The app sends the discount it showed. If it no longer stands, no payment page opens.

The invite page shows how many discounts are ready and on the way, never who the friends are.

Code: `netlify/lib/invites.mts`, `netlify/functions/invites.mts`, `invites-check.mts`. Tests: `test/invites.test.mjs` and the end of `ios/test/app.test.mjs`. The website's own bills page doesn't ask for a code.

## Turning it on (owner)
1. Turn accounts on first and try a sign-in.
2. Check VTpass's real commission against the fee. Two discounts cost ₦200 for each new customer.
3. In Netlify set `INVITES` to `on`, and deploy again.
4. Send app version 1.3 (`growth/store-page.md`, `growth/play-page.md`).

To turn it off, delete `INVITES` and deploy again. Rewards are kept, but can't be used while it is off.

## Not tried yet
Paystack's real card signature and dispute messages. The tests use made-up ones. Before launch, look at one real card payment: its order should have `metadata.paystack.card`.
