# Proof: optional accounts (2026-12-26)

Run on a computer, with the website's real functions, an in-memory database and pretend email, Paystack and VTpass. **Not tried:** a real email, a real iPhone or Android phone, the live database.

| Check | Result |
|---|---|
| Server tests (`npm test`), 11 of them new | 83 of 83 pass |
| App and website screen tests (`ios/`), 6 of them new | 48 of 48 pass |
| A code: used twice, old, replaced, for another address or purpose, 12 guesses at once | Refused |
| Meters and a token appear on a second phone; removing a meter on one removes it on the other | Pass |
| A meter added without internet | Reaches the account later |
| Another person signs in on the same phone, after signing out or after 90 days | Sees nothing of the first |
| Deleting in the app and on the website | Account gone, payment record kept |
| Accounts off | The app never mentions them; buying is unchanged |

The pictures show made-up people, meters and tokens.
