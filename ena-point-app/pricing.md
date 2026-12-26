# pricing.md: fees and offers (Pricing). Drafts; the owner sets every price

## Finding: the 1% service charge doesn't cover Paystack's fee
Paystack Nigeria, [checked 2026-12-22](https://support.paystack.com/en/articles/2130306): checkout costs 1.5% + ₦100, capped at ₦2,000, with the ₦100 waived under ₦2,500. A dedicated virtual account (a bank account number for each customer) costs 1%, capped at ₦300. Foreign cards cost 3.9% + ₦100 (Amex 4.5%).

| Top-up | Our 1% charge | Paystack checkout | Left | Paystack virtual account | Left |
|---|---|---|---|---|---|
| ₦1,000 | ₦10 | ₦15 | -₦5 | ₦10 | ₦0 |
| ₦2,000 | ₦20 | ₦30 | -₦10 | ₦20 | ₦0 |
| ₦5,000 | ₦50 | ₦175 | -₦125 | ₦50 | ₦0 |
| ₦10,000 | ₦100 | ₦250 | -₦150 | ₦100 | ₦0 |
| ₦20,000 | ₦200 | ₦400 | -₦200 | ₦200 | ₦0 |

So every checkout top-up must be paid for by the margin inside the tariff (₦285/kWh by default). `[ASK OWNER: what does a kWh cost us?]` Confirm with Paystack whether VAT is added to these fees.

**Recommendation:** open with checkout and the 1% charge, which is simple and ready. Add virtual accounts next: they break even, and paying by transfer to your own account number is familiar in Nigeria. Don't raise the charge first; fees are complaint 6.

## Disco tokens: a flat ₦100 loses money on big tokens
Checked 2026-12-26. Paystack's checkout takes 1.5% of everything the customer pays, plus ₦100 from ₦2,500 up, at most ₦2,000 ([Paystack](https://support.paystack.com/en/articles/2130306)). VTpass pays ENA a commission on each token. Its [published API rates](https://www.vtpass.com/commissions): Aba 1.7%, Benin and Kaduna 1.5%, Enugu 1.4%, Abuja 1.2% (at most ₦1,300), Yola 1.2%, Ibadan and Port Harcourt 1.1%, Ikeja 1% (at most ₦1,500), Eko and Kano 1%, Jos 0.9%. These replace the sample rates used here before. The page also shows 0% for "md" customers in Ikeja and Port Harcourt, probably maximum-demand (large business) meters: ask VTpass. The rates in ENA's own live account are the ones that count.

**The fee, in bands: approved by the owner on 2026-12-26.** Set so that no company loses ENA money at any amount, Jos included, before any VAT on Paystack's fee (see below). "Left" is what ENA keeps.

| Token | Fee | Left, Abuja | Left, Ikeja | Left with ₦100 flat, Abuja | Ikeja |
|---|---|---|---|---|---|
| ₦1,000 to ₦2,000 | ₦100 | ₦92 | ₦88 | ₦92 | ₦88 |
| to ₦5,000 | ₦150 | ₦33 | ₦23 | -₦16 | -₦26 |
| to ₦10,000 | ₦200 | ₦67 | ₦47 | -₦32 | -₦52 |
| to ₦20,000 | ₦250 | ₦86 | ₦46 | -₦62 | -₦102 |
| to ₦50,000 | ₦450 | ₦193 | ₦93 | -₦152 | -₦252 |
| to ₦100,000 | ₦750 | ₦339 | ₦139 | -₦302 | -₦502 |
| to ₦200,000 | ₦1,000 | ₦300 | ₦500 | -₦600 | -₦400 |

Each row is worked out at the top of its band.

They replace the flat ₦100 the owner chose on 2026-12-22. `DISCO_FEE_NAIRA` stays `100`: it is the fee on the smallest tokens and still the switch for selling. What bigger tokens add is `FEE_BANDS` in `netlify/lib/disco.mts`. To change a band, change it there and in the tests; to raise or lower them all, change the setting.

- **The risk:** reviewers say BuyPower and iRecharge charge ₦100 and OPay nothing. On a ₦20,000 token, ₦250 is more than any of them.
- **The way back to ₦100:** a Paystack virtual account (the customer pays by transfer to their own account number) costs 1%, at most ₦300. With a ₦100 fee, that leaves ENA about ₦70 or more on every size and every company. It needs [a registered business that has gone live, starts at 1,000 customers, and some business categories must check each customer's identity](https://paystack.com/docs/payments/dedicated-virtual-accounts/). That check would cost us complaint 2's "no BVN", so ask Paystack first which category ENA is in.
- Paystack's page doesn't say whether VAT is added to its fees. If it is, a ₦20,000 token leaves about ₦30 less, which in Jos would be a loss of about ₦4.

## What makes money
The owner put income first on 2026-12-26.
- **Electricity** brings people in. With bands it earns a little on every token; with a flat ₦100 it earns only on small ones.
- **Airtime and data** earn on small amounts: VTpass publishes 3% to 4% for API partners, before Paystack's fee.
- **Batteries, solar and meters** are the large sales, and they sell on the website now, in naira and dollars. `[ASK OWNER: what does ENA keep on each?]`

**Refer and earn:** BuyPower offers ₦500. At about ₦90 kept on a small token, ENA would need 6 small purchases to earn one ₦500 reward back. Don't copy the amount. If tried, pay the reward only after the new customer's paid purchases have covered it.

## Products
Prices are in `netlify/lib/shop.json`. Paystack costs at most ₦2,000 on any of them. Naira orders above ₦9,999,999 are charged in dollars through Stripe.

## First-purchase offer to test (one at a time)
| Offer | Cost per new customer | Why |
|---|---|---|
| No service charge on the first top-up | ₦10 to ₦200 | Cheapest; answers the fee complaint |
| ₦200 of units when a landlord connects a second meter | ₦200 | Grows by estate, where we control the meter |

Start with the first. Judge it by how many people buy a second time within 30 days.

## Checkout line
"You'll see here when your units reach the meter." (complaint 1)

## For the owner to fill
Cost per kWh, who sets each meter's tariff, delivery quote rules, Founding 50 monthly figures.
