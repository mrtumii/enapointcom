# Proof: the wallet (version 1.4, off)

360 x 800, made-up people, a pretend Paystack and VTpass.

| Check | Result |
|---|---|
| Sign in, add ₦10,000, buy ₦5,000 of power with one tap, see each line, ask for the rest back with an email code (`1` to `6`) | Pass |
| The same top-up reported four times at once: added once | Pass |
| Six purchases at once with money for two: two are paid, the balance stays above zero | Pass |
| A double tap, or five sends of the same tap: one payment | Pass |
| The answer is lost and the app is closed: trying again doesn't pay again | Pass |
| The owner approves a withdrawal twice at once: Paystack is asked once, for the right payment and amount (`staff`) | Pass |
| Paystack's answer to a withdrawal is lost: it is found later and not sent again, and can't also be put back | Pass |
| An undelivered purchase goes back to the wallet once, only after approval; a card buyer can choose the wallet (`7`) | Pass |
| A dispute, a refund by hand, or a balance changed by hand: the wallet is frozen | Pass |
| Test money can't be spent as real money | Pass |
| An account with money in it can't be deleted | Pass |
| Off, or without the written yes: nothing can be added or spent, and money can still be taken out | Pass |

Not tried: a real payment, a real withdrawal, a real phone.

Reviewed for money and security by a fresh reviewer, who ran the first version's tests on a real Postgres 16. They found ten problems around the money log, not in it. All ten were fixed. A second reviewer checked those fixes and found seven smaller ones, fixed too. The ones that could cost money have a test under "found by review" in `test/wallet.test.mjs`.
