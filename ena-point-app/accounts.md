# accounts.md: the optional account

Asked for by the owner on 2026-12-26, who approved the plan the same day: accounts first, then Refer & Earn, then a wallet. This file covers accounts only. **Off until the owner turns it on.**

## The rule
Complaint 2 is about logins and codes that fail. So **nobody is ever asked to sign in before a payment**, and buying never waits for an account. The app offers one in Help, in Orders and after a delivered purchase.

## How it works
- An account is an email address, proved with a 6-digit code. There is no password, and no Google or Facebook sign-in (Apple would then ask for another one beside it).
- It keeps saved meters, and shows every paid order that used the same email, token included. The receipt email already carries the token to that address.
- A code works once, for 10 minutes, with 5 guesses. An address gets one a minute, 5 an hour and 10 a day.
- A phone stays signed in for 90 days after it was last used, 10 phones at most. We store only fingerprints of codes and keys.
- Signing out takes the account's meters and orders off the phone. Orders paid with another email stay.
- Deleting needs its own code. It deletes the account and saved meters and signs out every phone. Payment records stay. It works in the app and on `/delete-account`, also while accounts are off.

Code: `netlify/lib/account.mts`, `netlify/functions/account.mts`, `account-code.mts`. Tests: `test/account.test.mjs` and the end of `ios/test/app.test.mjs`.

## Turning it on (owner)
1. In Netlify, set `RESEND_API_KEY` to a real key (it starts with `re_`), with enapoint.com verified in Resend. Without one no code can be sent, so accounts stay off.
2. Set `ACCOUNTS` to `on`, and deploy again.
3. Send app version 1.2 (`growth/store-page.md`, `growth/play-page.md`), after trying a sign-in on a real phone.

To turn it off, delete `ACCOUNTS` and deploy again. Buying carries on, and phones keep what they already have.

## Before a wallet uses this
- Someone who asks for many codes for another person's address can stop that person signing in for a while. Today that costs them only their list; with money in the account it needs another way in.
- The sign-in key is in the app's ordinary storage. Paying out money must ask for a new code.
