# ENA Point for iPhone

The app is a set of screens in `web/`, packed into a native iPhone app with Capacitor 8 (the same way as Howfar). It has no keys and sets no prices: it calls the API at www.enapoint.com, and the server decides what is on sale. Version 1.1 sells electricity and bills, once the server has switched them on, and shows ENA products as adverts. Version 1.0, on the App Store since 2026-12-25, sells products and no electricity.

App ID `com.enapoint.app`, version 1.1.0, iPhone only, iOS 15 or later.

## Get it onto the App Store (owner)

**1. The Apple account.** Use the company account that Howfar is on: the owner confirmed on 2026-12-23 that the same company runs Enapoint. Only the account is shared. ENA Point has its own app ID, app record, API key and secrets.

**2. Create the app at Apple.**
1. [Identifiers](https://developer.apple.com/account/resources/identifiers/list): press +, choose App IDs, then App. Description `ENA Point`, Bundle ID explicit, `com.enapoint.app`. No capabilities needed.
2. [App Store Connect](https://appstoreconnect.apple.com/apps): press +, New App. Platform iOS, name `ENA Point: Solar & Batteries`, language English, bundle ID `com.enapoint.app`, SKU `ena-point-ios`.

**3. Add four secrets** to [this repository](https://github.com/mrtumii/enapointcom/settings/secrets/actions). Never paste them in a chat.

| Secret | Where it is |
|---|---|
| `APPLE_TEAM_ID` | [Membership details](https://developer.apple.com/account#MembershipDetailsCard), Team ID |
| `ASC_ISSUER_ID` | App Store Connect, Users and Access, Integrations, App Store Connect API |
| `ASC_KEY_ID` | The same page, next to the key |
| `ASC_PRIVATE_KEY` | The text of the key's `.p8` file. Make a new key just for this app, named `ENA Point`, with **Admin** access. Apple lets you download it once. Don't reuse Howfar's key: each app is kept separate |

**4. Send a build to TestFlight.** GitHub, [Actions, ios](https://github.com/mrtumii/enapointcom/actions/workflows/ios.yml), Run workflow, branch `main`, tick **Send this build to TestFlight**. Later it appears in App Store Connect under TestFlight. Add yourself as an internal tester and open it with the TestFlight app.

**5. Submit it** when all of these are true:
- [ ] You tried the TestFlight app on your own iPhone, and Pay opened the payment page with the right price
- [ ] https://www.enapoint.com/privacy opens, and you agree with every line
- [ ] The store page is filled in from [`growth/store-page.md`](../growth/store-page.md), with pictures from the real app
- [ ] The company name on the Apple account is right for Enapoint

Then in App Store Connect choose the build and press **Add for Review**. Only the owner does this.

## Work on it
```
npm ci
npm run preview     # http://localhost:4599, with a fake shop, meters and payments
npm test            # taps through every screen; needs Playwright, and `npm ci` at the repository root
npm run open        # Xcode, on a Mac
```
A pull request that touches this folder also builds the app and opens it on an iPhone simulator (`.github/workflows/ios.yml`). Raise `MARKETING_VERSION` in the Xcode project for each new App Store version.

The look follows www.enapoint.com: graphite `#16181b` with white and the flame, set in Schibsted Grotesk. `web/img/mark.svg` is the ENA mark redrawn as a vector from `public/assets/img/brand/ena-mark.webp`; the app icon and opening screen are made from it.

| File | Holds |
|---|---|
| `web/js/logic.js` | What each order status means. No screen, no network |
| `web/js/native.js` | Everything that touches the phone or the network |
| `web/js/app.js` | The screens |
| `test/server.mjs` | The website's real functions with fake providers |
