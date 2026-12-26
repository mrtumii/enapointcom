# departments.md: running it after launch

Three departments draft, the owner decides in about 20 minutes each morning, and what was learned is written down so the next run starts from it.

| Department | Agent | Reads | Leaves for the owner | How often |
|---|---|---|---|---|
| Customers | researcher, then builder and tester | Store reviews of ENA Point, contact messages, crashes, `bugs.md`, stuck orders | Reply drafts, the one bug to fix next | Daily |
| Content | growth | `formats.md`, results the owner gives it | 3 hooks, one keep-or-drop call | Daily, outliers on Monday |
| Store | growth and pricing | Keywords, screenshots, fees, releases | One change to test | Weekly |
| Security | tester | The week's changes, webhook errors, settings list | What is unsafe, worst first | Weekly |

## The morning, 20 minutes
1. **Money first (5):** any order paid but not delivered? Clear it before anything else.
2. **Customers (5):** approve or correct the replies.
3. **Build (5):** merge or send back the one pull request that passed testing.
4. **Content (5):** pick a hook, note yesterday's numbers.

## Memory
Facts go in `facts.md`, results in `formats.md`, one lesson per run in `logbook.md`. If the owner corrects the same thing twice, it becomes a rule in `AGENTS.md`.

## Security
- Each agent has only the tools its job needs. Those that read strangers' text have no shell.
- Agents use test keys. Live keys are only in Netlify, and only the owner sets them.
- Only the owner merges, posts, refunds, changes prices or sends messages.
- Every quarter, and whenever someone leaves: replace the Paystack, Stripe and webhook secrets.
- Turn on two-step sign-in for Paystack, Stripe, Netlify, GitHub and the domain.

## When to switch it on
ENA Point 1.0 has been on the App Store since 2026-12-25, so start with its reviews and crashes. Content starts when the owner films the first hooks. The rest starts with the first real sale of units or bills.
