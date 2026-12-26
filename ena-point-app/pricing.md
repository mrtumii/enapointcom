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

## Disco tokens: what a flat fee leaves
ENA pays Paystack's checkout fee on the full amount and earns the supplier's commission. Commission rates are the ones in VTpass's sample answers, not a contract: Abuja 1.5%, Ibadan 0.6%. With a ₦100 fee added for the customer:

| Token | Paystack fee | Left, Abuja | Left, Ibadan |
|---|---|---|---|
| ₦1,000 | ₦16.50 | ₦98.50 | ₦89.50 |
| ₦5,000 | ₦176.50 | -₦1.50 | -₦46.50 |
| ₦10,000 | ₦251.50 | -₦1.50 | -₦91.50 |

So ₦100 about breaks even in Abuja and loses money where commission is low. **The owner chose ₦100 on 2026-12-22.** Check VTpass's real commission rates in the live account before launch, and set `DISCO_FEE_NAIRA` to `100`.

## What makes money
The owner put income first on 2026-12-26. On the figures above, which still need VTpass's real commission rates:
- **Tokens under ₦2,500** leave about ₦90 to ₦100 each. **Bigger tokens leave nothing or lose money:** ₦20,000 leaves -₦1.50 in Abuja and -₦181.50 in Ibadan. So electricity brings people in, but large tokens don't pay yet.
- **What could fix that, for the owner to choose:** a fee that grows with the amount, a cheaper way to pay (a Paystack virtual account costs 1%, at most ₦300, and needs no wallet), or a better commission from the supplier.
- **Airtime and data** earn a little on small amounts (`bills.md`, once pull request 41 is in).
- **Batteries, solar and meters** are the large sales, and they sell on the website now, in naira and dollars. `[ASK OWNER: what does ENA keep on each?]`

**Refer and earn:** BuyPower offers ₦500. At about ₦98 kept on a small token, ENA would need 6 small purchases to earn one ₦500 reward back, and on large tokens it never would. Don't copy the amount. If tried, pay the reward only after the new customer's paid purchases have covered it.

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
