# release.md: how a change reaches customers

Layers, not one gate. Each catches what the one before missed, and going back is quick when something gets through.

| Layer | What happens | Who |
|---|---|---|
| 1. Verification | `/verify`: the change is built, run and attacked, and its proof shown (table below) | Claude, before the pull request |
| 2. AI review | A reviewer with fresh context reads the diff, following `REVIEW.md` (`/code-review`) | Claude, before the owner is asked |
| 3. Security review | The same, for security only (`/security-review`). Always when the risk is high | Claude, separately from layer 2 |
| 4. Required checks | `check.yml`: types (once pull request 35 is in), packaging, secrets, payment tests, app screens, meter service. The iPhone and Android builds run too when the app changes | GitHub, on every pull request |
| 5. Approval | The owner merges. The "Risk" line in the list of checks says how closely to look | Owner |
| 6. After the merge | `after-merge.yml` tests main again, waits for Netlify, then checks the live site. Anything new that sells starts switched off | GitHub, then the owner |
| Underneath | Publish the last good version | Owner, in seconds |

## Proof: show it, don't say it
| Change | Run | Show |
|---|---|---|
| Payments, orders, suppliers | `npm run types && npm test`, with a new test that failed before the fix | The result, and the checks in `.claude/agents/tester.md`, step 4 |
| Website pages | `node site/build.mjs`, then open them at 360 x 800 and on a desktop size | Screenshots, compared with `/docs/DESIGN.md` once it is there |
| App screens | `SHOTS=<folder> npm test` in `ena-point-app/ios` | The result and the pictures |
| Meter service | `npm test` in `services/ena-meter-backend` | The result, on the simulated meter |
| A test copy of the site | `node scripts/check-live.mjs https://deploy-preview-<number>--enapointcom.netlify.app` | The result |

## Review findings
- Every finding is fixed or answered. The pull request sums up what was found. One that is still open goes on the pull request as an inline comment, and its thread is closed only by a fix or a reason. An open thread means: don't merge.
- A review covers the commit it read. New commits need another look, at the new part only. After 3 rounds, stop and question the approach.
- Layers 2 and 3 are a rule for agents: GitHub can't tell whether they were run, so the pull request says so. An agent's review never stands in for the owner's approval.

## What "Risk" means (`scripts/risk.mjs`)
| Risk | Touches | Before merging |
|---|---|---|
| Low | Documents, proof, drafts | Green, and no open thread |
| Medium | Pages, app screens, tests | Open the preview on a phone |
| High | Payments, orders, database, meter service, site and app builds, these checks | Read "What could go wrong" and the security review |

A pull request from anyone but the owner and Claude is always high risk, whatever the line says: its author could have changed the checks too.

## What stays with the owner
Whether to build it at all, everything rated high, and the evidence: read the proof and the findings, not the claim. If the proof doesn't show it, ask for another look before merging.

## Switches: new things start off
| To sell | Switch, in Netlify | Turn off by |
|---|---|---|
| Disco tokens | `DISCO_FEE_NAIRA` | Deleting it |
| ENA meter units | The meter backend or Acrel settings | Ask Claude first: see below |
| Any naira payment through Paystack | `PAYSTACK_SECRET_KEY` | Deleting it: naira goes back to Stripe |

After changing a switch, open Deploys and press Trigger deploy: Netlify gives new values only to new versions.

**Turning a switch off also stops the site working on orders already paid for.**
- **Disco tokens and Paystack:** they wait until the switch is back. A bank transfer still on its way isn't recorded until then either. Turn it back on as soon as the fault is fixed.
- **ENA meter units:** someone who pays just after the settings are deleted is **never** sent their units by the site, even with the settings back. Staff must credit them by hand.

Order of release: preview with test keys, then live but switched off, then on with one small purchase by the owner, then announced. Apps: TestFlight or Google Play internal testing first, then a phased (Apple) or staged (Google) release.

## Something is wrong on the live site
1. **Website:** open [Deploys](https://app.netlify.com/projects/enapointcom/deploys), choose the last good one, press Publish deploy. No rebuild. That version has the switches it was built with, so check that nothing you turned off is on sale again.
2. **Then undo the change in GitHub** (Revert on the merged pull request) or fix it. Otherwise the next merge puts the fault back.
3. **Money:** look for orders paid but not delivered since the merge. Going back does not deliver them.
4. **Database changes are not undone** by step 1. A migration must therefore work with the version before it: add first, remove in a later release.
5. **Apps can't be pulled back from phones.** Pause the phased or staged release and send a fixed build. What is on sale comes from the server, so switch it off there first.
6. Add a test that would have caught it, one line under "Got past us before" in `REVIEW.md` so reviewers look for that kind, and one line in `logbook.md` saying which layer should have caught it.

`after-merge.yml` opens an issue called "The live site needs a look" or "The tests fail on main", adds a comment if something else breaks, and closes it when all is well. It looks at the site about every 3 hours. GitHub stops that after 60 days without a change in the repository: turn it on again under Actions, after-merge.

## What the checks can't see
A real payment, a real token, a real meter, Netlify's own secret scan, and anything a supplier changes on its side.

## Where this differs from how Anthropic does it
The owner's model is Anthropic's own path for a change. ENA has one owner, so:
- **Claude's hosted Code Review isn't used.** It needs a Team or Enterprise plan. `/code-review` works on any plan.
- **One approver, not two.** The highest risk gets a separate security review instead of a second person. The owner still merges low-risk changes: agents never merge.
- **GitHub must not ask for an approving review.** Pull requests are opened from the owner's account, and GitHub doesn't let anyone approve their own.
- **No merge queue.** Main is tested again after each merge instead. If two merges clash, that is seen minutes later, not before.
- **Switches need a new version published,** so they take about a minute, not a second.
- **No nightly reviews and no scoring of the reviewer.** The list in `REVIEW.md` and the tests grow with each mistake instead.
