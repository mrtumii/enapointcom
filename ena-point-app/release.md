# release.md: how a change reaches customers

Layers, not one gate. Each catches what the one before missed, and going back is quick when something gets through.

| Layer | What happens | Who |
|---|---|---|
| 1. Verification | The builder runs the tests. The tester tries to break the change and leaves proof | Claude, before the pull request |
| 2. Required checks | `check.yml`: types, packaging, secrets, payment tests, app screens, meter service. The iPhone and Android builds run too when the app changes | GitHub, on every pull request |
| 3. Review | `/code-review` in a fresh session that did not write the change. Open findings are fixed or listed | Claude, before the owner is asked |
| 4. Security review | `/security-review`, always when the risk is high | Claude, separately from layer 3 |
| 5. Approval | The owner merges. The "Risk" line in the list of checks says how closely to look | Owner |
| 6. After the merge | `after-merge.yml` tests main again, waits for Netlify, then checks the live site. Anything new that sells starts switched off | GitHub, then the owner |
| Underneath | Publish the last good version | Owner, in seconds |

Layers 3 and 4 are a rule for agents. GitHub can't tell whether they were done, so the pull request must say.

## What "Risk" means (`scripts/risk.mjs`)
| Risk | Touches | Before merging |
|---|---|---|
| Low | Documents, proof, drafts | Green is enough |
| Medium | Pages, app screens, tests | Open the preview on a phone |
| High | Payments, orders, database, meter service, site and app builds, these checks | Read "What could go wrong" and the security review |

## Switches: new things start off
| To sell | Switch, in Netlify | Turn off by |
|---|---|---|
| Disco tokens | `DISCO_FEE_NAIRA` | Deleting it |
| ENA meter units | The meter backend or Acrel settings | Deleting them |
| Any naira payment through Paystack | `PAYSTACK_SECRET_KEY` | Deleting it: naira goes back to Stripe |

After changing a switch, open Deploys and press Trigger deploy: Netlify gives new values only to new versions. **Turning Disco tokens or Paystack off also stops the site working on orders already paid for**, and a bank transfer still on its way isn't recorded until the key is back. So first clear the waiting orders in the staff console, or turn the switch back on as soon as the fault is fixed.

Order of release: preview with test keys, then live but switched off, then on with one small purchase by the owner, then announced. Apps: TestFlight or Google Play internal testing first, then a phased (Apple) or staged (Google) release.

## Something is wrong on the live site
1. **Website:** open [Deploys](https://app.netlify.com/projects/enapointcom/deploys), choose the last good one, press Publish deploy. No rebuild.
2. **Then undo the change in GitHub** (Revert on the merged pull request) or fix it. Otherwise the next merge puts the fault back.
3. **Money:** look for orders paid but not delivered since the merge. Going back does not deliver them.
4. **Database changes are not undone** by step 1. A migration must therefore work with the version before it: add first, remove in a later release.
5. **Apps can't be pulled back from phones.** Pause the phased or staged release and send a fixed build. What is on sale comes from the server, so switch it off there first.
6. Write what happened in `logbook.md`, and add a test that would have caught it.

`after-merge.yml` opens one issue, "The live site needs a look", when a check fails, and closes it when the site is well. It looks every 3 hours or so.

## What the checks can't see
A real payment, a real token, a real meter, Netlify's own secret scan, and anything a supplier changes on its side.
