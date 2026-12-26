# ENA Point for Android

The same app as on the iPhone: the screens are in [`../ios/web`](../ios/web), packed here into a native Android app with Capacitor 8. A change there changes both apps. It has no keys and sets no prices, and it sells only the electricity and bills the server has switched on (`../ios/web/js/version.js`).

App ID `com.enapoint.app`, version 1.4.0, Android 7 or later, built for Android 16 (API 36), which [Google Play has required since 31 August 2026](https://developer.android.com/google/play/requirements/target-sdk).

## Get it onto Google Play (owner)

**1. The Google Play account.** [Play Console](https://play.google.com/console). Use an **organisation** account in the company's name. Google asks for the company's [D-U-N-S number](https://support.google.com/googleplay/android-developer/answer/13628312), which is free but can take up to 30 days. A **personal** account opened after 13 November 2023 must first run a [closed test with 12 people for 14 days](https://support.google.com/googleplay/android-developer/answer/14151465).

**2. Create the app.** Play Console, Create app. Name `ENA Point: Solar & Batteries`, English (United Kingdom), App, Free.

**3. Make the upload key, once.** It proves that a file comes from you. Open [Google Cloud Shell](https://shell.cloud.google.com), a terminal in your browser, and paste:
```
openssl req -x509 -newkey rsa:4096 -nodes -days 10950 -subj "/CN=ENA PLUS LTD" -keyout ena-key.pem -out ena-cert.pem && cat ena-key.pem ena-cert.pem | base64 -w0 > ena-upload-key.txt && cloudshell download ena-upload-key.txt
```
Open the downloaded `ena-upload-key.txt`, copy all of it, and save it as the [repository secret](https://github.com/mrtumii/enapointcom/settings/secrets/actions/new) `ENA_ANDROID_UPLOAD_KEY`. Keep the file somewhere private. Never paste it in a chat. If it is lost, Google can reset it, because Google Play holds the key that customers' phones check.

**4. Build the file.** GitHub, [Actions, android](https://github.com/mrtumii/enapointcom/actions/workflows/android.yml), Run workflow, branch `main`, tick **Make the signed file for Google Play**. When it is green, download **ena-point-for-google-play** at the bottom of the run and unzip it.

**5. Try it first.** Play Console, Test and release, Internal testing, Create new release. Drop in the `.aab` file, add your own Gmail address as a tester, and install it from the link Google gives you.

**6. Send it for review** when all of these are true:
- [ ] You tried it on an Android phone, and Pay opened the payment page with the right price
- [ ] The store page and the App content answers are filled in from [`growth/play-page.md`](../growth/play-page.md)
- [ ] https://www.enapoint.com/privacy opens, and you agree with every line

Then promote the release to Production. Only the owner does this.

## Work on it
```
npm ci
npm run open        # Android Studio
```
Screens are previewed and tested from `../ios` (`npm run preview`, `npm test`). A pull request that touches this folder or the screens also builds the app and opens it on an Android 12 and an Android 16 emulator (`.github/workflows/android.yml`). Raise `versionName` in `android/app/build.gradle` for each new version; the build number is GitHub's run number.

What is different from the iPhone:
- The phone's back button goes back one page, then to the first tab, then leaves the app.
- Payment pages open in a Chrome tab. Android doesn't let an app close that tab, so the customer closes it after paying. The order page then checks the payment.
- The tabs hide while someone is typing.
- Nothing is copied to a Google backup, because the app says details stay on the phone.
