# accounts.md: the optional account

Asked for by the owner on 2026-12-26, who approved the plan the same day: accounts first, then Refer & Earn, then a wallet. This file covers accounts only. **Off until the owner turns it on.**

## The rule
Complaint 2 is about logins and codes that fail. So **nobody is ever asked to sign in before a payment**, and buying never waits for an account. The app offers one in Help, in Orders and after a delivered purchase.

## How it works
- An account is an email address, proved with a 6-digit code. There is no password, and no Google or Facebook sign-in (Apple would then ask for another one beside it).
- It keeps saved meters, and shows every paid order that used the same email, token included. The receipt email already carries the token to that address.
- Anyone can type somebody else's email when they pay. So an order started on another phone only shows in Orders: its meter is never offered on the home page or under "Buy again".
- Two phones can change the list at once. Each saves over the version it read, and merges when another phone was first.
- A code works once, for 10 minutes, with 5 guesses. An inbox gets one a minute, 5 an hour and 10 a day, for signing in and for deleting separately. The whole site sends about 100 an hour and 500 a day at most (many requests at the same moment can pass it slightly), and emails staff once a day at that limit, so a flood can't stop receipts. Raise `PER_SITE` in `account.mts` when real customers come near it, and check it fits the Resend plan.
- A phone stays signed in for 90 days after it was last used, for a year at most, on 10 phones at most. A lost phone can be signed out from another. We store only fingerprints of codes and keys.
- Signing out takes the account's meters and orders off the phone. Orders paid with another email stay.
- Deleting needs its own code. It deletes the account and saved meters and signs out every phone. Payment records stay. It works in the app and on `/delete-account`, also while accounts are off.

Code: `netlify/lib/account.mts`, `netlify/functions/account.mts`, `account-code.mts`. Tests: `test/account.test.mjs` and the end of `ios/test/app.test.mjs`.

## Turning it on (owner)
1. In Netlify, set `RESEND_API_KEY` to a real key (it starts with `re_`), with enapoint.com verified in Resend. Without one no code can be sent, so accounts stay off.
2. Set `ACCOUNTS` to `on`, and deploy again.
3. Send app version 1.2 (`growth/store-page.md`, `growth/play-page.md`), after trying a sign-in on a real phone.

To turn it off, delete `ACCOUNTS` and deploy again. Buying carries on, and phones keep what they already have.

## With the wallet (`wallet.md`)
- Someone who asks for many codes for another person's address can stop that person signing in on a new phone for a while. Phones that are signed in keep working, and withdrawals have their own codes, so the money stays reachable from them.
- The sign-in key is in the app's ordinary storage. It is enough to spend from the wallet. Taking money out needs a new code, and it only goes back to the card or account it came from.
