# Proof: ENA Point for Android, 2026-12-23

Built and opened by GitHub on emulators (`.github/workflows/android.yml`), using the live shop at www.enapoint.com. Every pull request that changes the app repeats these checks.

| Check | Android 12 | Android 16 |
|---|---|---|
| Opens on the shop with the website's live products | Pass | Pass |
| ENA bar sits under the clock and battery, tabs above the phone's buttons | Pass | Pass |
| Help and the message form open | Pass | Pass |
| The keyboard opens, the tabs make room, the message can be typed | Pass | Pass |
| Back: closes the keyboard, then Help, then the shop, then leaves the app | Pass | Pass |
| Comes back after leaving, and opens Meters | Pass | Pass |
| No crash and no error from the app's own pages | Pass | Pass |
| Asks only for internet and notification permissions; built for API 36 | Pass | Pass |

App screens and payments steps with a fake Paystack: 18 of 18 tests pass (`ios`, `npm test`).

Not tested: a real Android phone, a real payment, a delivered reminder, a slow 3G connection, and signing with the owner's own key (a throwaway key worked).

Pictures: `android-12.jpg`, `android-16.jpg`.
