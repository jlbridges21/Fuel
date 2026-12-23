# Point & Eat for iPhone: how it is built

For developers and Claude Code. The owner's steps are in [ios-launch.md](ios-launch.md).

## How it works

| Topic | Decision |
|---|---|
| App type | Capacitor 9 with every screen bundled inside the app. It never loads the live website (`server.url` is not used). |
| One codebase | `npm run ios:web` copies `src/` to `.ios-build.nosync/`, leaves out server code, admin, marketing and web-only pages, and exports static files to `ios-web/`. The normal `npm run build` is untouched. Code checks `NATIVE` (`src/lib/native/flag.ts`). |
| Pages with an id | `/meal/<id>` on the web is `/meal?id=<id>` in the app. Always use `mealHref()`. The server's notification links are translated by `src/lib/native/links.ts`. |
| Native shell | SwiftUI app in `ios/App`, bundle ID `com.pointandeat.app`, iPhone only, portrait, iOS 17+. Swift plugins: `PointEatSecure` (Keychain), `PointEatStore` (protected files), `PointEatApple` (Sign in with Apple). |
| Servers and keys | Set in `ios/App/Config/*.xcconfig` and handed to the pages at launch, never baked into the bundle. Debug uses the local test stack; `Local.xcconfig` (not in git) can override it. Release builds stop with a clear error until the Supabase values are filled in. |
| Sign-in | The app sends a Supabase access token (`Authorization: Bearer`); the web still uses cookies. `requireUser()` treats both the same (row-level security, disabled accounts, admin checks). Only `capacitor://localhost` may call the API from another origin. |
| Session | One Keychain item (readable after first unlock, this device only) in the shared group `com.pointandeat.shared`. Refreshes happen one at a time, and only a firm refusal signs someone out. |
| Saved data | One protected file per user for Home, Progress and meals, plus the offline outbox. Erased on sign-out and account deletion. Coach chats are never saved. |
| AI limit | `AI_BUDGET_PER_USER_USD` (default $2) per person per UTC month, reserved in the database under a per-person lock (`reserve_user_ai_budget`). The old saved app-wide amount is read as the alert amount, never as a per-person limit. The alert only warns. |
| AI permission | `user_consents` keeps every choice with its version. The server refuses AI without a current yes. If what is sent changes, raise `AI_CONSENT_VERSION` in `src/lib/consent-info.ts` and everyone is asked again. |
| Push | `sendPush()` sends to web push and Apple. Devices are rows in `push_subscriptions` (`apns:<token>`). Dead tokens are removed. A phone belongs to whoever is signed in on it. |
| Crash reports | Sentry in the pages and in Swift, off until a DSN is set. `src/lib/crash.ts` removes messages, addresses, bodies and anything that could be personal. |
| App updates | `GET /api/app/version`, set in the app's **Admin** page → "iPhone app versions". A failed check never blocks anyone. |

### The native experience (prompt 2)

| Topic | Decision |
|---|---|
| Shell | `ios/App/Native/Shell`. One web view inside a native frame: tab bar, back swipe, screen transitions, pull to refresh, haptics. Pages talk to it through `src/lib/native/shell.ts`. Each tab keeps its place. |
| Text size | iOS text size becomes the CSS variables `--ts` and `--tt`. `scripts/scale-text.mjs` makes every font size follow them when the app's pages are built; the website is unchanged. |
| Camera | `Native/Camera`, one camera for Food, Barcode and Label. Photos are shrunk and stripped of location and camera details on the phone. The system photo picker needs no library permission. |
| Scans | `Native/Scans`. The photo is saved on the phone first, then sent by an iOS background upload. The id is chosen on the phone and becomes the meal's id, so retries give one meal and one charge. The server does the work in `src/lib/scans.ts` after replying. Interrupted scans are picked up by the app, by Home, or by the existing 5-minute job. |
| Device key | Background uploads, widgets and Siri use a limited key per phone (`device_keys`, `src/lib/device.ts`), not the sign-in session. It can scan, log water, read today's numbers and sync Health, nothing else. Signing out ends it. |
| Undo | Deleting keeps a copy for a while (`deleted_items`; meals are hidden, not deleted). Undo puts back the same row with the same id. |
| Apple Health | `Native/Health`. Reads only what is new since the last run. Everything we write is marked with our id, so it is updated, deleted and never read back in. Imports go through the same duplicate check as Garmin and Strava (`src/lib/health`). Connecting takes over from the old Shortcut. |
| Widgets, Siri, Control Center | `ios/App/Widgets`, `ios/App/Shared`, `Native/Intents`. The app saves today's numbers for them in the shared App Group. **Siri actions must exist only in the app, never in the widget**, or iOS can't find them while the app is closed (`tests/unit/ios-intents.test.ts`). |
| Time zone | The account's time zone decides which day it is. After travelling, Home asks which one to use. |
| Builds | The Swift scripts build from a copy in `~/Library/Caches/PointAndEat`, because Xcode can hang on folders iCloud syncs. If a pages build hangs, `find . -flags +dataless` lists files iCloud has removed from this Mac. |

### Payments (prompt 3)

| Topic | Decision |
|---|---|
| Buying | `ios/App/Native/Purchases` wraps RevenueCat's Swift SDK (`purchases-ios-spm`). Prices always come from the App Store. The person is identified by their Supabase user id at sign-in and logged out at sign-out. |
| Who decides | The server. After a purchase or restore the app calls `POST /api/billing/sync`, which asks RevenueCat with the secret key (`REVENUECAT_API_KEY`). The phone's own word is never trusted, and a late webhook changes nothing for the buyer. |
| Late or missing news | RevenueCat's webhook (`/api/webhooks/revenuecat`) keeps renewals, expiry, refunds and transfers up to date. Old and repeated events are ignored. |
| Plan state | `subscriptions` and `profiles.plan`. Grace period keeps access. Complimentary people are never changed by billing. |
| Free scans | 50 successful photo, label or text scans, counted by the server. Coach, search, barcode, favorites and manual logging never need a plan. |
| Plans screen | `src/components/billing/paywall.tsx`, opened with `openPaywall()`. On the website it never appears. |
| Testing | `ios/App/Tests/Products.storekit`, `scripts/ios-store.sh`, and a stand-in for RevenueCat's servers in `scripts/local-stack/revenuecat.mjs`. |
| Safety checks | A Release archive stops with an error if the RevenueCat key is blank, isn't an `appl_` key, or if a server address isn't secure. |

### Good to know
- **Widgets** never refresh the sign-in session: Supabase replaces the refresh token on each use, which would sign the app out.
- **Privacy labels** (App Store Connect) must match `PrivacyInfo.xcprivacy`, which already lists Health and Fitness. Purchases are included.
- **App review** will ask about Apple Health: the reason texts are in `Info.plist`, the screen is Profile → Integrations & activity → Apple Health.
- Keep internal `fuel` names (storage keys, env vars, the health crypto salt). Renaming them breaks existing data.

### Commands
| To | Run |
|---|---|
| Start the local stack, then the app server | `npm run stack` and `npm run dev:e2e` (two Terminal tabs) |
| Rebuild the pages and the Simulator app | `npm run ios:build` |
| Copy new pages into Xcode only | `npm run ios:sync` |
| Rebuild only the Swift parts | `scripts/ios-swift-build.sh` |
| Swift tests (a Simulator must be open) | `scripts/ios-test.sh` |
| Test | `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:db`, `npm run test:e2e` |

The browser tests expect a freshly started local stack: stop `npm run stack` with Ctrl-C and start it again before each full run. Addresses ending in `@codes.test` need an emailed code; read it at `http://127.0.0.1:54321/test/mailbox?kind=signup&email=…`.
