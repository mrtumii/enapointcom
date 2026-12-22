# SETUP.md: tools to install, in this order

| # | Tool | For | Status |
|---|---|---|---|
| 1 | [Playwright MCP](https://github.com/microsoft/playwright-mcp) | Tester taps through the site like a customer | In `.mcp.json` |
| 2 | [Paystack MCP](https://github.com/PaystackOSS/paystack-mcp-server) | Tester checks test payments. It refuses live keys. In public preview | In `.mcp.json`; needs your test key |
| 3 | GitHub, Netlify and Stripe connectors | Pull requests, previews, dollar payments | Connect in Claude's settings |
| 4 | [XcodeBuildMCP](https://github.com/getsentry/XcodeBuildMCP) | Builds and taps the iPhone app | Later, on a Mac, when `ios/` starts |

Skills worth having, both built into Claude Code: `/code-review` on every pull request and `/security-review` on anything touching money.

**Paystack test key:** set `PAYSTACK_TEST_SECRET_KEY` in the environment you run Claude Code in. Use the `sk_test_` key and never put it in a file here.

**Use an agent:** open Claude Code in this repository and say, for example, "use the tester agent on this branch". Claude Code asks once before it uses the tools in `.mcp.json`.

**Refresh the reviews:** `cd ena-point-app/scripts && npm install && node reviews.mjs`. It takes under a minute. Then: "use the researcher agent on ena-point-app/scripts/reviews.csv".

**Turn on Paystack on the site (owner, in Netlify and Paystack):**
1. In Paystack, once the account is activated: Developers, API Configuration has the keys. Under Developers, Webhooks, set the live webhook URL to `https://www.enapoint.com/api/payments/webhook`.
2. In Netlify: add `PAYSTACK_SECRET_KEY` (live key for Production, test key for Deploy Previews) and `PAYSTACK_WEBHOOK_SECRET` (the `whsec_` signing secret for the same mode). Mark both as secret.
3. Redeploy. Naira orders in the shop go to Paystack; dollar orders stay on Stripe. Units stay off until the meter link is ready.
4. Open a checkout and check the price on Paystack's page. If you want a full test, buy an item yourself (the cheapest is ₦135,000), check the order in the staff console, then refund it in Paystack.
