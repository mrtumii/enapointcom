# DESIGN.md: how ENA looks and behaves

For the website and both apps. Written 2026-12-24 from the code. The values live in `public/assets/css/site.css` (website) and `ena-point-app/ios/web/app.css` (apps). **If this file and the CSS differ, fix whichever is wrong in the same pull request.**

## 1. The idea
Graphite, white, and one flame. The flame is the energy in the ENA mark, so it marks energy, the next step or where you are, and nothing else. If everything glows, nothing does.

Four principles, in order:
1. **The truth is the loudest thing on the screen.** Status, price and reference come before decoration.
2. **One main action per screen.** Everything else is quieter.
3. **Made for a cheap phone, one hand and a weak signal.** Then make it nice on a laptop.
4. **The same ENA everywhere.** A customer moving from website to app shouldn't notice a change of company.

## 2. Colour
| Name | Value | Use |
|---|---|---|
| Ink | `#16181b` | Text, dark areas, the website's main button |
| Steel | `#565d65` | Second-level text |
| Mist | `#8b929a` | Borders of fields and large marks. **Not for text people must read:** 3.2 to 1 on white |
| Line | `#e3e5e8` | Dividers |
| Paper | `#f5f6f7` website, `#f3f4f6` apps | Quiet background |
| Flame | `#f26b1d` | Marks, focus ring, underline. **Not for small text on white, nor white text on it:** 3.1 to 1 |
| Energy | `#f7931e` to `#f26b1d` to `#e3262e` | The meter level and the energy line |
| Act (apps) | `#cf3f08` to `#c0201f` | The apps' main button: a flame dark enough for white text |
| Good / waiting / problem | `#1f7a4d` / `#9a5b00` website, `#8a5100` apps / `#b3261e` | Status only |

- Text needs a contrast of at least 4.5 to 1, large text 3 to 1.
- **Colour never carries meaning alone.** Every status also has words, and an icon where there is room.
- The website and apps are light only. Don't add a dark theme to one of them.

## 3. Type
- **Schibsted Grotesk** everywhere. The apps carry the font file inside; the website loads it from Google Fonts.
- Website body 17 px, small text no less than 13 px. App body 17 px, notes 15 px, tab labels 12 px.
- Headings are heavy (700 to 800) and tight. Body text is regular.
- Money, meter numbers and tokens use equal-width digits. Meter numbers and tokens are shown in groups of four.

## 4. Space, shape and touch
- Anything you tap is at least **44 px** high. The apps' main buttons and fields are 52 px.
- Form fields use text of 16 px or more, or the iPhone zooms the page.
- Website corners 6 px and 12 px, up to 1240 px wide. App cards 18 to 20 px, buttons 14 px.
- **No sideways scrolling from 320 px up.** Test at 320, 360, 390, 768, 1024 and 1440.
- The apps leave room for the notch, the home bar and Android's buttons (`env(safe-area-inset-*)`), and for the keyboard.

## 5. The screens that carry the money
**Before payment** show, in this order: what it is for, part of the owner's name when there is a meter, the fee, the total. The button says the amount: "Pay ₦5,100".

**After payment** the customer sees one of these, never a bare spinner:

| State | Colour | Say | Always include |
|---|---|---|---|
| Not confirmed | Waiting | "Waiting for your payment" | "If you've paid, don't pay again" |
| Paid, not delivered | Waiting | "Paid. Waiting for your meter" | The order number, and that nothing more is needed |
| Being checked | Waiting | "Our team is checking this order" | "Your payment is safe" |
| Done | Good | "Your token is ready" | The token, large |
| Not completed | Problem | "The payment didn't go through" | What to do if money left the account |

The words come from `orderState()` in `ena-point-app/ios/web/js/logic.js`. Change them there, and check the website says the same.

- A double tap makes one order: the button switches off while it works.
- The order is saved on the phone **before** the payment page opens.
- The payment page opens where the customer can see the address and the padlock.

## 6. Words
- Short sentences, everyday words. "Meter number", not "device identifier".
- An error says what happened, whether money was taken, and what to do next. "We can't reach the meter service right now, so we haven't taken a payment. Please try again in a few minutes."
- Never blame the customer. Never show a code or a technical message.
- Write naira as ₦5,000 and energy as 12.5 kWh.
- Words we don't use yet are in [PRODUCT](PRODUCT.md#7-words-we-dont-use-yet).

## 7. Languages
The website is in English, French and Arabic; the apps are in English. Arabic reads right to left, so check that layout too. When a shared page changes, change all three. A missing translation is better than a wrong price or promise.

## 8. Everyone can use it
- Every button works with a keyboard and shows a flame outline when selected.
- Every field has a visible label; the hint inside it isn't a label.
- Pictures that say something have a description; decoration is hidden from screen readers.
- Movement is short and stops for people who ask their phone for less motion.
- Errors are announced to screen readers (`role="alert"`).

## 9. Slow phones and slow networks
- No outside scripts, trackers or chat widgets. [SECURITY](SECURITY.md#6-website-and-app-protection) blocks them anyway.
- Pictures are compressed and have a set size, so the page doesn't jump while loading.
- When the server can't be reached, say so and offer "Try again". Keep what the customer typed.
- Animation is never needed to understand a page.

## 10. Each platform
| Platform | Watch for |
|---|---|
| Website | A 360 px phone first, then Safari on iPhone, Chrome on Android, and a laptop |
| iPhone | Notch and home bar, upright only, light mode, the payment page closing by itself after success |
| Android | The back button and swipe (closes the keyboard, then the page, then leaves), the keyboard covering a form, old WebViews (`old.html` explains how to update) |
| Store pictures | Real screens from the build being submitted, with no made-up orders or ratings |

## 11. Known differences to fix
- The staff console, partner pages and payment return pages still use an older style (`ena.css`: other fonts, cream and maroon). Customers see the return page straight after paying, so it should move to the main style first.
- The website's main button is ink and the apps' is flame. This is deliberate for now. `[ASK OWNER: keep both?]`

## 12. Before a screen is approved
- [ ] Looked at on 320 and 360 px, a laptop, an iPhone size and an Android size
- [ ] One main action, and the true status is the first thing you notice
- [ ] No sideways scroll, nothing under 44 px to tap, nothing hidden by the notch or keyboard
- [ ] Tried with no signal, a slow signal and a double tap
- [ ] Long names, 20-digit meters and ₦33,000,000 still fit
- [ ] French and Arabic checked if the page exists in them
- [ ] Screenshots saved in `ena-point-app/proof/<name>/`
