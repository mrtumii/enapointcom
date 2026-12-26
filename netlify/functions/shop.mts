import type { Config, Context } from "@netlify/functions";
import { accountsEnabled } from "../lib/account.mts";
import { emailReady } from "../lib/email.mts";
import { json } from "../lib/http.mts";
import { invitesEnabled, MIN_FRIEND_NAIRA, SAVING_NAIRA } from "../lib/invites.mts";
import { discosOnSale, MAX_DISCO_NAIRA, MIN_DISCO_NAIRA, discoEnabled, discoFee, discoMissing } from "../lib/disco.mts";
import { billFees, billsOnSale } from "../lib/bills.mts";
import { MAX_HELD_NAIRA, MAX_TOPUP_NAIRA, MIN_TOPUP_NAIRA, walletEnabled } from "../lib/wallet.mts";
import { topupProvider, TOPUP_AMOUNTS } from "../lib/payments.mts";
import { isPaystackTestKey, paystackSecret } from "../lib/paystack.mts";
import {
  MAX_MINOR, MAX_QUANTITY, NGN_PER_USD, POLICY, canBuy, checkoutEnabled, config as shop, defaultCurrency, isTestKey, onLiveSite, products, unitMinor,
} from "../lib/shop.mts";

// The catalogue as the pages render it. "providers" says who takes each currency, or null
// when nobody can yet; the pages show "Request a quote" there instead of "Buy now".
export default async (_req: Request, context: Context) => {
  const providers = { NGN: paystackSecret() ? "paystack" : checkoutEnabled() ? "stripe" : null, USD: checkoutEnabled() ? "stripe" : null };
  const on = Boolean(providers.NGN || providers.USD);
  const country = context.geo?.country?.code || "";
  return json({
    checkout: on,
    checkoutMessage: on ? "" : "Online payment isn't switched on for this site yet. Request a quote and our sales team will send payment details.",
    providers,
    testMode: (checkoutEnabled() && isTestKey()) || (Boolean(paystackSecret()) && isPaystackTestKey()),
    country,
    defaultCurrency: defaultCurrency(country),
    ngnPerUsd: NGN_PER_USD,
    maxQuantity: MAX_QUANTITY,
    collection: shop.collection,
    policy: POLICY,
    topups: { provider: topupProvider(), amounts: TOPUP_AMOUNTS },
    // Disco tokens. null until a supplier is connected, and the pages don't mention them.
    discos: discoEnabled() ? { feeKobo: discoFee()! * 100, minNaira: MIN_DISCO_NAIRA, maxNaira: MAX_DISCO_NAIRA, list: discosOnSale() } : null,
    // Airtime, data, TV, internet and exam PINs. null until the owner sets a fee for at least one.
    bills: billsOnSale(),
    // Optional accounts. The app offers none while this is false.
    accounts: accountsEnabled(),
    // Refer & Earn: what each person gets off, and the smallest first purchase. null while it is off.
    invites: invitesEnabled() ? { savingKobo: SAVING_NAIRA * 100, minNaira: MIN_FRIEND_NAIRA } : null,
    // Adding money to a wallet, and paying from it. null while it is off.
    wallet: walletEnabled() ? { minNaira: MIN_TOPUP_NAIRA, maxNaira: MAX_TOPUP_NAIRA, holdNaira: MAX_HELD_NAIRA } : null,
    // On test copies only: what is still to set up, and the fees that are.
    ...(onLiveSite() ? {} : { emailKeySet: emailReady(), discosMissing: discoMissing(), feesSet: { disco: discoFee(), bills: billFees() } }),
    products: products().map((p) => {
      const { sku: _sku, ...shown } = p;
      return {
        ...shown,
        buyable: on && canBuy(p),
        // Totals above this many units can't be charged in naira (₦9,999,999.99, the most every card brand accepts), so they're charged in dollars.
        maxNgnQuantity: canBuy(p) ? Math.floor(MAX_MINOR / unitMinor(p, "NGN")) : 0,
      };
    }),
  });
};

export const config: Config = { path: "/api/shop", method: "GET" };
