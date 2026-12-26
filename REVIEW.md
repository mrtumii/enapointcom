# REVIEW.md: what matters when reviewing a change here

Failure here looks like this: **a customer pays and gets nothing, or gets it twice, or a page says something that isn't true.** Look for those first. The rules are in `ena-point-app/AGENTS.md`, section 3 (money).

## Report
- Start with a count: "2 important, 1 nit", or "Nothing to fix". Say which commit you read.
- Tag each finding **Important** (a customer, money, access or the live site is harmed), **Nit**, or **Pre-existing** (the change didn't cause it).
- Give the file and line, and how it fails: this input, this result. If you can't show how, leave it out. Don't guess from a name.
- At most 3 nits. None about style.
- Name the kind of mistake, so every copy of it gets fixed, not one line.

## Always check
- Does the change do what the pull request says, at the root cause?
- **Money:** the server sets the amount. Paid only when the provider's API says so. A webhook twice, late or forged changes nothing. A double tap makes one order.
- **Silence from a supplier may be a sale:** ask what happened, never buy again.
- **Test and live never mix.** No key, token or customer detail in code, logs, or this public repository.
- **Words:** nothing on sale that the server hasn't switched on, no speed or price that isn't in `ena-point-app/facts.md`, English, French and Arabic in step.
- **Database:** the version before this one must still work after the migration.
- **Release checks:** a workflow or test made weaker is Important unless the pull request says why.
- A line in `AGENTS.md`, `docs/` or this file that the change makes untrue.

## Skip
`public/*.html` built from `site/pages/` (review the source), lock files, `ena-point-app/proof/`, `ena-point-app/growth/`, and the generated projects in `ena-point-app/ios/ios/` and `ena-point-app/android/android/`, except permissions and signing.

## Rounds
Read the whole change the first time, then only what is new. Don't repeat a finding. After 3 rounds, stop and question the approach.

## Got past us before
Each of these reached the live site or a customer-facing copy. Look for the same kind. Add a line when something new gets through, and a test that would have caught it.
- Power units were charged for while nothing could deliver them.
- Receipts showed a "backup token" that no meter accepts.
- Test copies of the site used the live Stripe key.
- Every Netlify build failed for days, and nothing said so.
- Pull requests that touched only the website ran no tests.
