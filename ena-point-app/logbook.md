# logbook.md: one dated line per agent run

| Date | Agent | Model | What changed | PR |
|---|---|---|---|---|
| 2026-12-20 | setup | - | Folder, rules, facts and seed files created | - |
| 2026-12-20 | setup | - | AGENTS.md added; app folder copied into the site repo | - |
| 2026-12-22 | scout + researcher | opus | targets.md and complaints.md rebuilt from 885 low-star reviews. Lesson: headline ratings hide it; BuyPower is 4.3 stars and still has the most "paid, no token" reviews | this PR |
| 2026-12-22 | builder + tester | opus | Paystack takes naira for units and shop orders. Lesson: "abandoned" means "still paying", not "failed" | this PR |
| 2026-12-22 | pricing + growth | opus | Paystack fees checked, store page and first hooks drafted. Lesson: the 1% service charge doesn't cover Paystack's checkout fee | this PR |
| 2026-12-22 | builder + tester | opus | Paid units go to the ENA meter service, which switches the power. Lesson: Acrel's API documents no top-up command, and its login field is `params`, not `parameters` | PR 22 |
| 2026-12-22 | builder + tester | opus | Website measured on 6 screen sizes; "Check a meter" fixed, "Get help" gives a case number (complaint 3), unproven claims removed. Lesson: a variable named `t` hid the translator, and the catch-all error message hid the bug | this PR |
| 2026-12-22 | builder + tester | opus | Meter service can be put online with one command and tests itself with a simulated meter. Lesson: a blank password must turn a login off, not leave it open | PR after 22 |
| 2026-12-22 | builder + tester | opus | BuyPower's buying steps added to /meter (name check, review, saved meters) and Disco tokens built but switched off. Lesson: a lost answer from a supplier may still be a sale, so ask, never resend | this PR |
| 2026-12-22 | builder + tester | opus | ENA Point for iPhone built on the website's API, with a TestFlight workflow, privacy page and store page. Owner chose to launch before units, so 1.0 is the shop and meter checker. Lesson: don't name an app after a feature that is off; Apple reviews what is there | this PR |
| 2026-12-22 | builder + tester | opus | Staff page for Disco tokens: what is connected, the VTpass wallet, and "Check and try again" for stuck orders. Lesson: ask the supplier about the last purchase before any retry, also when a person presses the button | this PR |
| 2026-12-22 | builder + tester | opus | Test copies of the site refuse live payment and supplier keys. Lesson: the previews were using the live Stripe key, so a test order could have charged a real card | this PR |
| 2026-12-23 | builder | opus | First TestFlight run stopped: the Apple key was saved under APPLE_TEAM_ID. The workflow now names a misplaced secret before any tool can print it. Lesson: check a secret's shape first, public logs can show what masking misses | this PR |
| 2026-12-23 | builder + tester | opus | App redesigned to match the website: ENA name on every tab, one battery card with a size picker, pay bar, sharp icon and opening screen. Lesson: products that differ only in size belong on one card | this PR |
| 2026-12-23 | builder + tester | opus | ENA Point for Android from the same screens, opened on Android 12 and 16 emulators, with Google Play page and steps. Lesson: read what a plugin does by default; the reminder would have sent Android users to a settings page | this PR |
| 2026-12-24 | builder + tester | opus | Test copies name the Disco settings still missing. Lesson: "it is off" doesn't tell the owner which of six settings to fix | this PR |
| 2026-12-24 | builder + tester | opus | First pretend Disco token bought through VTpass on a test copy, without Paystack. Lesson: VTpass can take over 10 seconds or not answer at all, so a slow purchase must be asked about, never sent again | this PR |
| 2026-12-24 | builder + tester | opus | The app leads with electricity, with airtime, data, TV, internet, exam PINs and "Buy again" beside it. Off until the owner sets fees and a new app version is reviewed. Lesson: one supply line for everything VTpass sells keeps "ask, never send twice" in one place | this PR |
| 2026-12-24 | builder + tester | opus | ENA meters (price on request) on the home, metering, products and shop pages, and the 12 electricity companies marked "Coming soon". Lesson: the site talked about meters everywhere but never offered one | this PR |
| 2026-12-24 | builder + tester | opus | The website sells electricity and every bill on one page, /bills, and leads with them as soon as the live settings are in. Aba and Kano stay off the live site until a real purchase works. Lesson: try every service at the supplier before listing it; two of twelve companies failed | this PR |
