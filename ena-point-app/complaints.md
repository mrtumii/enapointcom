# complaints.md: the file that decides what gets built, tested and said

Researcher run, 2026-12-26. It replaces the run of 2026-12-22, whose counts came from keywords.

- **Data:** 916 one and two star reviews of 18 Nigerian electricity apps, Google Play and the App Store, 22 Dec 2025 to 24 Dec 2026. BuyPower has 410 of them.
- **Method:** each review was read, up to its first 330 characters, and sorted by hand. One review can count more than once, and 214 gave no clear reason. Counts are close, not exact. They show what unhappy customers say, not how often a purchase fails.
- Quotes are exact, with no reviewer names. Full report: [What customers hate about BuyPower](https://claude.ai/artifact/WP2j3NPcTndpCoeovxBK3U). The sorted reviews are in the project's files, `enapoint-research/low-star-reviews-sorted-2026-12-26.csv`.

| # | Complaint | All 18 apps | BuyPower |
|---|---|---|---|
| 1 | I paid and got no token | 168 | 97 |
| 2 | The app is down or won't let me in | 276 | 83 |
| 3 | Support never answers | 168 | 89 |
| 4 | My token or my refund takes days | 127 | 74 |
| 5 | My money is lost or stuck in the app's wallet | 129 | 59 |

**The numbers are names, not ranks.** Other files and tests say "complaint 1" or "complaint 5", so a number keeps its meaning. Number 1 comes first because it is BuyPower's biggest. Two were widened in this run: 4 now includes refunds, and 5 includes transfers that never showed.
Next: a confusing app with no history or receipt (83), charges and too few units (42), tokens the meter rejects (7).

"Enapoint today" below: neither units nor Disco tokens are on sale yet. **Built** means in pull request 41, not merged on 2026-12-26 and off until the owner switches it on. Store captions and checkout lines are used only once the thing they describe is live.

## 1. I paid and got no token
- "They take your money and give you no token" (BuyPower, App Store, Nov 2026)
- "I bought light, but I haven't gotten any unit." (BuyPower, Dec 2026)
- "payment successful but to give token is always an issue..." (BuyPower, Jul 2026)

**Fixed means:** pay ₦1,000 on a phone, close the page, open the order again. It says Waiting, Delivered with the token, or Refund, with a reference and what happens next.
**Enapoint today:** built. A refused purchase is tried again by itself, and nothing is ever bought twice. **Missing:** one real purchase from each electricity company, and the token by SMS as well as on screen and by email.
**Checkout line:** "Your token shows here and in your email." **Store caption:** "Your token stays in your orders." **Video:** "Paid for light. No token. Has this happened to you?"

## 2. The app is down or won't let me in
- "it's have be 3days now and it's been saying something went wrong" (BuyPower, Oct 2026)
- "how is it that an OTP expires 2 seconds after it is delivered" (Eko Power App, Dec 2026)
- "I cannot and will not give you my BVN." (Abapower, App Store, Dec 2026)

**Fixed means:** buy on a 360 px phone on slow 3G without an account, a password, a code or a BVN. If a company can't sell right now, the customer reads that before typing anything.
**Enapoint today:** no account, password, code, BVN or NIN. Built: no payment page opens if the meter check or our supplier balance fails. **Missing:** a notice naming the company that is down, and a second supplier, because everything depends on VTpass.
**Checkout line:** "No account needed." **Store caption:** "No account. No password. No BVN." **Video:** "Why does buying light need your BVN?"

## 3. Support never answers
- "u will call and call they will never pick up." (BuyPower, App Store, Aug 2026)
- "I have been on call waiting for more than 17 minutes yet, no one to attend to me." (BuyPower, Nov 2026)
- "wen you have an issue it takes one year to respond" (BuyPower, Dec 2026)

**Fixed means:** from an order, tap "Get help", send a message in 30 seconds, and see a case number and a promised reply time. Then the reply comes within that time.
**Enapoint today:** "Get help" gives a case number straight away, and we promise a reply within one working day. **Missing:** evenings and weekends, when people buy light: `[ASK OWNER: support hours and WhatsApp number]`.
**Checkout line:** "Get help from any order." **Store caption:** "Every problem gets a case number." **Video:** "They said: you are the 20th person on the line."

## 4. My token or my refund takes days
- "till today I have not received the token" (BuyPower, Oct 2026)
- "What was supposed to be 3-5 working days has now gone for over 2weeks." (BuyPower, Jun 2026)
- "I WAITED FOR 7 WORKING DAYS AND I STILL GOT DISAPPOINTED." (iRecharge, Aug 2026)

**Fixed means:** time 20 real purchases from payment to token, and publish the slowest, not the best. For a refund, the customer sees each step and the date it was sent.
**Enapoint today:** not measured. Built: the whole payment goes back, our fee included, once the owner approves it. **Missing:** the measurement, and speed. The owner's approval plus Paystack's 3 to 10 working days could be slower than the 3 to 5 that BuyPower's customers are already angry about.
**Checkout line, store caption, video:** none. Make no speed claim before it is measured.

## 5. My money is lost or stuck in the app's wallet
- "I’ve funded my wallet twice today and nothing is reflecting in the app" (BuyPower, App Store, Jul 2026)
- "you cannot withdraw your money there to try buying power from another app." (BuyPower, Jun 2026)
- "how can someone put money and cant get the money back if he or she wants to" (BuyPower, Aug 2026)

**Fixed means:** a customer never puts money in a wallet. A bank transfer that arrives late still finds its order.
**Enapoint today:** no wallet: each payment is for one order. **Missing:** a test with slow transfers from OPay, PalmPay and Moniepoint, the banks reviewers often name.
**Checkout line:** "No wallet to fund." **Store caption:** "Pay for units, not a wallet." **Video:** "Is your light money stuck in an app wallet?"

## What to build next, in this order
1. Go live with the electricity companies that passed testing, and buy one real token from each (1).
2. Faster refunds (4). The owner decides how: today every refund waits for approval.
3. The token by SMS, and a way to find an old token on a new phone (1, 4).
4. A person on WhatsApp in the evenings and at weekends (3).
5. A notice naming the companies that are down (2).
6. A second supplier (2).
