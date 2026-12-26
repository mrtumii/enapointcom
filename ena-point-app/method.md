# method.md: one person, six agents, one shared folder

The owner's method, step by step, and where each step lives at ENA. The owner approves, corrects and decides. The agents do the rest.

| Step | Who | Where it lives | Where it stands, 2026-12-26 |
|---|---|---|---|
| 1. Find the app worth beating | Scout | `targets.md` | Done: BuyPower, AEDC MyPower and MomasPay recommended. `[ASK OWNER: confirm the 3]` |
| 2. Read its 1 and 2 star reviews | Researcher | `complaints.md` | Done: 916 reviews, top 5 in customers' words |
| 3. Show the agents your taste | Owner | `taste/` | Look A and BuyPower's layout recorded. More apps welcome |
| 4. Build one screen at a time | Builder | `.claude/agents/builder.md` | Working. The next fixes are at the end of `complaints.md` |
| 5. Try to break it | Tester | `.claude/agents/tester.md`, `proof/` | Working. Pull request 38 adds `/verify` and `release.md` |
| 6. Set the price and the offer | Pricing | `pricing.md` | Fees chosen, electricity in bands. The first-purchase offer is not |
| 7. Find a format that works | Growth | `formats.md`, `growth/` | Not started: 9 first lines drafted, none filmed |
| 8. Keep it running after launch | Three departments | `departments.md` | Ready to start with store reviews |

## complaints.md decides
Reviews go in; five things come out: what gets built, what gets tested, the line above the Pay button, the store screenshots, and the first line of every video. Work that answers no complaint, and that the owner didn't ask for, isn't done. When two jobs compete, the one that brings in money sooner goes first (`AGENTS.md`).

## The builder's loop
Write one screen, build and run it, tap through it and take screenshots, check it against the complaint. If it fails, fix it and go again. The owner sees it only when it passes.

## The growth loop
Find outliers every Monday, test 3 hooks a day, and keep going until one works 3 times and people ask for the app. Then hand it to creators with fresh accounts. Ads come last, and only behind winners.

## Starting an agent
- **In the Claude project:** ask in the project chat, for example "Use the scout agent to refresh the targets". Each job gets its own thread. Reviews, fixes and store work go in separate threads.
- **In Claude Code on a computer:** the same words, in this repository.

## Where ENA differs from the pictures
- The agent files are in `.claude/agents/`, not `agents/`, because Claude Code loads them from there.
- There is no paywall. People pay for power, so the "paywall headline" is the checkout line, and Pricing works on fees and the first purchase.
- The screens are web code inside the iPhone and Android apps, not SwiftUI, so one screen is built once for both. The builder runs it in a browser at phone size; the iPhone and Android builds run on GitHub.
- Revenue isn't public for Nigerian apps, so Scout uses installs and ratings unless the owner supplies a revenue export.
