# Proof: optional accounts (2026-12-26)

Run on a computer, with the website's real functions, an in-memory database and pretend email, Paystack and VTpass. **Not tried:** a real email, a real iPhone or Android phone, the live database.

| Check | Result |
|---|---|
| Server tests (`npm test`), 16 of them new | 88 of 88 pass |
| App and website screen tests (`ios/`), 13 of them new | 55 of 55 pass |
| A code: used twice, old, replaced, for another address or purpose, 12 guesses at once | Refused |
| Meters and a token appear on a second phone; removing a meter on one removes it on the other | Pass |
| A meter added without internet | Reaches the account later |
| Another person signs in on the same phone, after signing out or after 90 days | Sees nothing of the first |
| Deleting in the app and on the website | Account gone, payment record kept |
| Two phones add meters at the same time | Both kept |
| Meters arrive from another phone while an amount is being typed | The meter being paid for doesn't change |
| Someone else pays with this customer's email | Shown in Orders only, never offered as their meter |
| Many codes asked for: same inbox with +tags, one internet address, the whole site | Stopped at 5, 30 and 100 an hour; staff emailed once |
| Accounts off | The app never mentions them; buying is unchanged |

The pictures show made-up people, meters and tokens.
