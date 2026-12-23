# Apple rules audit

Checked December 23, 2026 against the App Review Guidelines (updated October 16, 2026), Upcoming Requirements, the auto-renewable subscriptions page and the App Store Connect field limits on developer.apple.com.

"Pass" means the app does it and it was seen working or read in the code. "Owner" means it depends on a step in `docs/ios-launch.md`.

| Rule | What Apple asks | Result |
|---|---|---|
| 1.4.1 Health accuracy | Show the method, tell people to see a doctor, no measurements from sensors alone | **Pass.** Profile > Help & about > How we calculate lists formulas, sources and limits. Results are called estimates, and the app says it isn't medical advice |
| 1.5 Contact | An easy way to reach support | **Pass.** Send feedback in Profile, and the Support page opens signed out too |
| 2.1 Complete app | Final version, demo account, server on, purchases visible | **Pass / Owner.** No placeholders or "beta" text. Reviewer script and notes are ready. You run the script and send both subscriptions with the version |
| 2.3 Honest listing | Text and pictures match the app, no prices, no other platforms, made-up people | **Pass.** Pictures were taken from this build with sample data. The listing says which features need a plan |
| 2.5.4 Background use | Only for its stated purpose | **Pass.** Notifications that deliver finished scans, and Apple Health updates |
| 2.5.14 Recording | Clear when the camera or microphone is on | **Pass.** iOS shows its own dot. The camera stops when closed |
| 3.1.1 In-App Purchase | Digital features sold only through Apple, with Restore | **Pass.** No other way to pay is mentioned anywhere in the app |
| 3.1.2 Subscriptions | Full price most prominent, period, what you get, renewal terms, Terms and Privacy links, easy to cancel | **Pass.** All on the plans screen. Manage Subscription is on Profile > Plan |
| 3.1.2(a) Existing features | Don't take away what people already paid for | **Pass.** Nothing was sold before |
| 4.2 More than a website | Useful native app | **Pass.** Every screen is inside the app. Native camera, background scans, offline use, Apple Health, widgets, Siri and Control Center |
| 4.8 Sign-in choices | Needed only with third-party sign-in | **Pass.** Email and Sign in with Apple. No Google or Facebook sign-in |
| 5.1.1(i) Privacy policy | Link in the app and in App Store Connect | **Pass / Owner.** In Profile, sign-in, sign-up and the plans screen. You paste the link in App Store Connect |
| 5.1.1(ii), (iii) Permission and minimum data | Ask first, explain why, work without it | **Pass.** Camera, microphone, notifications and Health are each asked when needed. Choosing single photos needs no library access |
| 5.1.1(v) Accounts | Delete the account inside the app | **Pass.** Profile > Account > Delete account. It also ends Sign in with Apple, and says that an Apple subscription must be cancelled separately |
| 5.1.2(i) Sharing with AI companies | Name them and get permission first | **Pass.** "Allow AI features?" names Anthropic and OpenAI. The server refuses AI without a yes. It can be withdrawn in Privacy & data |
| 5.1.2(vi), 5.1.3 Health data | No ads, nothing false written to Health, not in iCloud, say what is used | **Pass.** No ads or tracking code. Saved files are left out of iCloud backup. Only meals, water and weight the person logged are written |
| 5.1.4 Children | Extra rules for children | **Pass.** Adults only, 18 or older is confirmed at sign-up |
| 5.2 Other people's brands | No misuse of names and logos | **Pass.** Restaurant names appear only as text to find their menu items, with no logos, and not in the store pictures |

## Technical requirements

| Requirement | Result |
|---|---|
| Built with Xcode 26 / iOS 26 SDK or later | **Pass.** Xcode 27.3, iOS 27.3 SDK. Runs on iOS 17 and later |
| Privacy manifests | **Pass.** App, widgets, Capacitor, RevenueCat and Sentry each include one, checked inside the archive |
| Encryption | **Pass.** `ITSAppUsesNonExemptEncryption` is No: only standard HTTPS and Apple's own encryption |
| Entitlements | **Pass.** Sign in with Apple, push, HealthKit with background delivery, App Group, Keychain sharing. Xcode changes push from development to production when it signs for the App Store |
| Icons, launch screen | **Pass.** |
| Version | 1.0.0, build 1. Each new upload needs a higher build number |
| Secrets in the app | **Pass.** None. Only public keys are inside |
| Release archive | **Pass, unsigned.** Signing needs your Apple account |

## What could still cause a rejection

1. **Purchases don't load for the reviewer.** The most common cause is an unsigned Paid Apps agreement, or subscriptions not attached to the version. The checklist covers both.
2. **The reviewer can't scan.** Their account must exist in production, with a working AI key and free scans left. Test it yourself the same day.
3. **"Medical" questions.** Calorie targets can draw extra questions. Point them to How we calculate.
4. **Name and logo.** `Point & Eat` must be free on the App Store. Apple only tells you when you create the app record.
