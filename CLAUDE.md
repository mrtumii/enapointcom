# Enapoint: website, web checkout and the ENA Point apps

Static pages (`site/pages/`, built into `public/`), Netlify functions in TypeScript (`netlify/`), a Node meter service (`services/`), and one set of app screens for iPhone and Android (`ena-point-app/ios/web/`).

- **Goal:** people in Nigeria pay for power and get it. **Not a goal:** a wallet, accounts, or selling station shares.
- **Show it works, don't say it.** Run `/verify` on every change to what customers see or pay. `ena-point-app/release.md` lists the proof each kind of change needs. Put the output in the pull request.
- **Before asking the owner to merge:** a reviewer with fresh context reads the diff, following `REVIEW.md`.
- If a reviewer keeps finding the same mistake, fix the source: a test first, then a rule in `AGENTS.md` or `REVIEW.md`.

@ena-point-app/AGENTS.md
