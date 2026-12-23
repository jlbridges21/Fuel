# Point & Eat for iPhone: launch guide

Prompt 1 of 3 built the foundation (live since December 22, 2026). Prompt 2 added the native experience: camera, snap and go, offline photos, Apple Health, widgets, Siri and Control Center. **Prompt 2 is on branch `ios-app` and is not merged, pushed or deployed.** Prompt 3 adds payments, final QA and the App Store package.

**Owner: jump to [Owner steps](#owner-steps).** With a real iPhone in hand: [Real-iPhone test](#real-iphone-test).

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

### For the next session
- **Widgets** never refresh the sign-in session: Supabase replaces the refresh token on each use, which would sign the app out.
- **Payments**: account deletion already warns that an Apple subscription continues and links to where it is cancelled. Call RevenueCat's `logIn` with the Supabase user id.
- **Privacy labels** (App Store Connect) must match `PrivacyInfo.xcprivacy`, which already lists Health and Fitness. Check it again when purchases are added.
- **App review** will ask about Apple Health: the reason texts are in `Info.plist`, the screen is Profile → Integrations & activity → Apple Health.
- A scan refused for payment reasons shows on the card with `ai_trial_ended` or `ai_budget`. Prompt 3 can point that button at the plans screen.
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

## What was checked

On December 23, 2026, on branch `ios-app`:

| Check | Result |
|---|---|
| Typecheck and lint | No errors |
| Unit tests | 474 of 474 pass |
| Swift tests | 27 of 27 pass (offline queue, retries, Health, widget numbers and pictures) |
| Database tests | All pass, including running the new migration twice |
| Browser tests | 90 of 90 pass, including repeated scans, Undo and offline |
| Website build, admin included | Builds. No secret patterns found in the browser files. The unsigned Release iPhone app builds too, without the test-only switches |

**Used by hand in the Simulator, with the local test stack and fake AI:**
- iPhone 17e: every screen in light, dark and large text. iPhone 18 Pro Max: every screen in light, the main ones in dark and in large text. iPhone SE: every pop-up sheet in large text, the main screens in dark, and sign-in in light. Reduce Motion (screens fade instead of sliding).
- Not tried by hand while signed out: the widget and Control Center buttons, Log Water and Log a Meal. They use the same "sign in first" check as Calories Left.
- Camera: food, several angles with a note, label, barcode, photo picker, access not asked yet, access denied. The uploaded photo held no location, date or camera details.
- Scans: closing the app mid-scan, no connection, a very slow connection, restarting before the connection returned, and all nine results a card can show. Each gave one meal and one scan used.
- Deleting by swiping and Undo, also on a slow connection and with a sheet open. The exact row came back.
- Signing out with an unsent photo: it warns, erases it, and the next person sees nothing.
- Midnight, and changing time zone in both directions.
- Apple Health: Apple's permission sheet, reading and later deletions, writing a meal and water once each, editing, turning one type off, and removing everything we wrote.
- Home Screen widgets and their buttons, Control Center's Scan Food, and Scan Food, Log Water, Log a Meal and Calories Left from Spotlight. Signed out, Calories Left says to sign in first.

## Not verified, and why

| What | Why |
|---|---|
| The real camera, flash, lenses, focus, and reading a real barcode | The Simulator has no camera. A stand-in picture was used |
| How haptics feel | The Simulator has none |
| Health arriving while the app is closed, and Apple Watch data | Needs a real iPhone |
| Lock Screen widgets on a real Lock Screen, and numbers hiding when locked | The Simulator can't edit the Lock Screen. The widget pictures were checked, and the numbers are marked private |
| Action Button and speaking to Siri | The Simulator has neither. The same actions were run from Spotlight |
| VoiceOver by ear | Every control's label and order was read from the accessibility list, not listened to |
| Start speed | Test builds in the Simulator are much slower than a phone |
| Real Sign in with Apple, push delivered by Apple, anything signed | Needs the Apple Developer setup |
| Real AI answers and costs | Tests use fake AI so they cost nothing |

## Real-iPhone test

About 25 minutes, after owner steps 2 to 8. Use a test account. Write down anything that differs.

1. **Start.** Close the app and open it. The logo should give way to Home in about 2 seconds, with no black or white flash.
2. **Camera.** Tap **+** → camera. It asks first and explains why. Check that it opens in about a second, pinch zoom, tap to focus, flash, and 0.5× if your phone has it. Take a photo: you are back on Home at once and the green camera dot goes away.
3. **Barcode and label.** Scan a packaged food, then photograph its Nutrition Facts.
4. **Haptics.** You should feel a light tap for the shutter, a found barcode, and a deleted item. Nothing should buzz while scrolling.
5. **Snap and lock.** Allow notifications in Profile → Reminders. Take a photo and lock the phone at once. A notification should arrive, and tapping it opens the meal.
6. **Airplane mode.** Take two photos, swipe the app away, open it again: both are waiting. Turn airplane mode off: each becomes one meal at the right time.
7. **Apple Health.** Profile → Integrations & activity → Apple Health → Continue → allow. Log a meal and find it in the Health app (Browse → Nutrition). Delete it here: it disappears there.
8. **Health in the background.** Swipe up to the Home Screen but don't close the app. Add a weight in the Health app, wait 15 minutes, then open Point & Eat: it is there. If not, check Settings → General → Background App Refresh. With an Apple Watch, do the same with a short workout, and check it counts once if Garmin or Strava also has it.
9. **Lock Screen widgets.** Hold the Lock Screen → Customize → add Point & Eat. Lock the phone and cover the Face ID camera: the numbers should be hidden. If they aren't, look at Settings → Face ID & Passcode → Lock Screen widgets.
10. **Home Screen widgets.** Add the small and medium ones. Log a meal: they update within a minute. Tap Water on the medium one.
11. **Siri.** Swipe the app away, then say "Log water in Point & Eat", "How many calories do I have left in Point & Eat" and "Scan food with Point & Eat".
12. **Action Button and Control Center.** Settings → Action Button → Shortcut → Point & Eat → Scan Food, then hold the button. In Control Center, press **+** → Add a Control → Point & Eat.
13. **VoiceOver.** Turn it on, then log water and open the camera without looking. Every button should say what it does.
14. **Signed out.** Sign out. The widgets show no numbers, and Siri says to sign in first.

## Known issues
- Siri and Spotlight started from a fully closed app took about 10 seconds in the Simulator, and one start showed a white screen for up to a second. Step 1 and 11 of the real-iPhone test check this.
- iOS decides when to wake the app for Health. Steps and active energy arrive at most hourly.
- Apple never says whether reading Health was refused, so the screen can only say that data may be missing.
- The daily cleanup checks each person's 200 oldest stored photos for leftovers per run, so a very large backlog takes several days.
- On account deletion, emails already sent stay in Resend's own logs (its API cannot delete them). A late RevenueCat event may still arrive for a deleted user id.
- The offline notice relies on iOS reporting "no connection". On Wi-Fi without internet, saved data still shows but the notice may not.
- The softer update reminder covers the bottom of the sign-in screen until "Later" is tapped.
- If Apple can't be reached during deletion, the account is still deleted and the failure is recorded in the error log.

## Owner steps

Do these in order. **New since prompt 2:** steps 1 to 3 have new parts, and step 11 has the privacy policy date to set when you merge.

### 1. Merge the code
The foundation is live. Prompt 2 waits on branch `ios-app`. **Run the new database file (step 2) first**, then tell Claude Code "merge ios-app into main and push".

### 2. Update the database (before deploying)
1. Go to **supabase.com/dashboard** and open the Point & Eat project.
2. Left menu → **SQL Editor** → **New query**.
3. Two earlier files must already have been run: `20261212000001_open_signup_plans_waitlist.sql` and `20261214000001_admin_platform.sql`. If you aren't sure, run each again in that order; running them twice is safe.
4. Open `supabase/migrations/20261222000001_ios_foundation.sql`, copy everything, paste it, and press **Run**. You should see "Success". The website that is live now keeps working. (Done December 22, 2026.)
5. **New:** do the same with `supabase/migrations/20261223000001_ios_native.sql`. It adds scans, Undo and the iPhone's Apple Health connection. Running it twice is safe, and the live website keeps working.

### 3. Set up Apple (needs the paid Apple Developer Program)
1. Go to **developer.apple.com/account**. Under **Membership details**, copy your **Team ID** (10 characters).
2. Go to **Certificates, Identifiers & Profiles** → **Identifiers** → **+** → **App IDs** → **Continue** → **App** → **Continue**.
   - Description: `Point and Eat`
   - Bundle ID: **Explicit**, `com.pointandeat.app`
   - Tick **Push Notifications**, **Sign in with Apple** (leave it as a primary App ID), **App Groups** and **HealthKit**. Under HealthKit, leave "Clinical Health Records" off.
   - **Continue** → **Register**.
   - Again **Identifiers** → **+** → **App IDs** → **App**. Description: `Point and Eat Widgets`. Bundle ID: **Explicit**, `com.pointandeat.app.widgets`. Tick **App Groups** only. **Register**.
   - **Identifiers** → **+** → **App Groups**. Description: `Point and Eat Shared`. Identifier: `group.com.pointandeat.shared`. **Register**.
   - Open each of the two App IDs → **App Groups** → **Configure** → tick `group.com.pointandeat.shared` → **Continue** → **Save**.
3. **Keys** → **+**. Name: `Point and Eat Sign in`. Tick **Sign in with Apple** → **Configure** → choose the App ID above → **Save** → **Continue** → **Register** → **Download**. Copy the **Key ID**.
4. **Keys** → **+** again. Name: `Point and Eat Push`. Tick **Apple Push Notifications service (APNs)**. Press **Configure** and choose **Sandbox & Production** and **Team Scoped**. If Apple only lets you pick one environment, choose **Production**: TestFlight and App Store installs will get notifications, but builds run straight from Xcode will not. Register, download and copy its **Key ID**.
5. Each `.p8` file downloads only once. Keep both somewhere safe, such as a password manager. Never email them or add them to the code.

### 4. Add the server settings and deploy
1. Go to **vercel.com** → the Point & Eat project → **Settings** → **Environment Variables**. Add these for **Production**:

| Name | Value |
|---|---|
| `APPLE_TEAM_ID` | Your Team ID |
| `APPLE_SIGNIN_KEY_ID` | Key ID of `Point and Eat Sign in` |
| `APPLE_SIGNIN_PRIVATE_KEY` | Everything in that key's `.p8` file (open it with TextEdit), including the BEGIN and END lines |
| `APNS_KEY_ID` | Key ID of `Point and Eat Push` |
| `APNS_PRIVATE_KEY` | Everything in that key's `.p8` file |
| `AI_BUDGET_PER_USER_USD` | `2` |
| `AI_SPEND_ALERT_USD` | The monthly total at which you want a warning, for example `25` |
| `NEXT_PUBLIC_SENTRY_DSN` | From step 9. You can add it later |

2. Delete the old `MONTHLY_AI_BUDGET_USD` if it is there. It is no longer used.
3. **Before deploying, turn on custom SMTP in Supabase** (step 5, item 2). Supabase locks the email templates until it is on, and the new sign-up screen needs the new template.
4. Deploy (push `main`, or ask Claude Code to).
5. Open the app's **Admin** page → AI settings, and check that the per-person limit is $2 and the alert amount is what you want.

### 5. Switch emails to 6-digit codes (right after deploying)
Do this **straight after** step 4. The new sign-up screen asks for a code, so the email has to contain one. Links in emails already sent keep working.

In **supabase.com/dashboard** → your project → **Authentication**:
1. **Sign In / Providers** → **Email**: **Email OTP Length** `6`, **Email OTP Expiration** `3600`, **Confirm email** on. **Save**. (The expiry also applies to team invitation links, so invited people should open theirs within an hour.)
2. **Emails** → **SMTP Settings**: turn on **custom SMTP**, because Supabase's built-in email is for testing and only sends a few per hour. Use Resend (your domain must show "Verified" at **resend.com/domains**):
   - Host `smtp.resend.com`, port `465`, username `resend`, password: a Resend API key (**resend.com/api-keys** → **Create API key** → **Sending access**).
   - Sender email: an address on your verified domain, such as `hello@mail.pointandeat.com`. Sender name: `Point & Eat`.
3. **Rate Limits**: raise **emails per hour** to suit your sign-ups, for example `100`.
4. **Emails** → **Templates** → **Confirm sign up**. Subject: `{{ .Token }} is your Point & Eat code`. Replace the whole body with:

```html
<!doctype html>
<html><body style="margin:0;background:#F7F9FC;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#0A1B4D">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F9FC;padding:32px 16px"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFFFF;border-radius:16px;overflow:hidden">
<tr><td align="center" style="padding:32px 40px 0"><img src="https://app.pointandeat.com/email/logo.png" width="210" alt="Point &amp; Eat" style="display:block;width:210px;height:auto;border:0"></td></tr>
<tr><td align="center" style="padding:24px 40px 8px"><h1 style="margin:0 0 12px;font-size:24px;line-height:1.25">Your sign-up code</h1>
<p style="margin:0;font-size:16px;line-height:1.55;color:#4A5878">Enter this code in Point &amp; Eat to finish creating your account:</p>
<p style="margin:24px 0;font-size:38px;line-height:1.2;font-weight:700;letter-spacing:8px;color:#0A1B4D">{{ .Token }}</p>
<p style="margin:0;font-size:14px;line-height:1.5;color:#4A5878">This code works for 1 hour. Only the newest code works. Never share it: we will never ask you for it.</p></td></tr>
<tr><td align="center" style="padding:20px 40px 32px;font-size:13px;line-height:1.5;color:#5B6785">If you didn’t create an account, you can ignore this email.<br><br>Point &amp; Eat, LLC · <a href="https://pointandeat.com/privacy" style="color:#5B6785">Privacy</a> · <a href="https://pointandeat.com/terms" style="color:#5B6785">Terms</a></td></tr>
</table></td></tr></table></body></html>
```

5. **Reset password**. Subject: `{{ .Token }} is your Point & Eat reset code`. Replace the whole body with:

```html
<!doctype html>
<html><body style="margin:0;background:#F7F9FC;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#0A1B4D">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F9FC;padding:32px 16px"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFFFF;border-radius:16px;overflow:hidden">
<tr><td align="center" style="padding:32px 40px 0"><img src="https://app.pointandeat.com/email/logo.png" width="210" alt="Point &amp; Eat" style="display:block;width:210px;height:auto;border:0"></td></tr>
<tr><td align="center" style="padding:24px 40px 8px"><h1 style="margin:0 0 12px;font-size:24px;line-height:1.25">Your password reset code</h1>
<p style="margin:0;font-size:16px;line-height:1.55;color:#4A5878">Enter this code in Point &amp; Eat to choose a new password:</p>
<p style="margin:24px 0;font-size:38px;line-height:1.2;font-weight:700;letter-spacing:8px;color:#0A1B4D">{{ .Token }}</p>
<p style="margin:0;font-size:14px;line-height:1.5;color:#4A5878">This code works for 1 hour. Only the newest code works. Never share it: we will never ask you for it.</p></td></tr>
<tr><td align="center" style="padding:20px 40px 32px;font-size:13px;line-height:1.5;color:#5B6785">If you didn’t ask for this, you can ignore this email. Your password hasn’t changed.<br><br>Point &amp; Eat, LLC · <a href="https://pointandeat.com/privacy" style="color:#5B6785">Privacy</a> · <a href="https://pointandeat.com/terms" style="color:#5B6785">Terms</a></td></tr>
</table></td></tr></table></body></html>
```

6. Leave the **Invite user** template alone; invitations still use a link.
7. Test it: sign up at app.pointandeat.com with a spare email address, then try "Forgot password?".

(The same two emails are saved in `brandkit/email/confirm-signup.html` and `reset-password.html`.)

### 6. Turn on Apple sign-in in Supabase
**Authentication** → **Sign In / Providers** → **Apple** → turn it on. **Client IDs**: `com.pointandeat.app`. Leave the secret key blank (it is only for Apple sign-in on websites, which we don't offer; if Supabase insists on one, tell Claude Code). **Save**.

### 7. Give the iPhone app its settings
The Supabase address and publishable key are already in `ios/App/Config/Release.xcconfig` (added 2026-12-22). Never put a **secret** or **service_role** key there.

Still to do: in `ios/App/Config/Shared.xcconfig`, set `DEVELOPMENT_TEAM = ` to your Team ID.

### 8. Try it on your iPhone
1. In Terminal, in the project folder:
   ```bash
   npm run ios:sync
   ```
   ```bash
   open ios/App/App.xcodeproj
   ```
2. **Xcode** → **Settings** → **Accounts** → **+** → sign in with your Apple Developer account.
3. Click the blue **App** at the top left → target **App** → **Signing & Capabilities** → tick **Automatically manage signing** and choose your team. Do the same for the target **PointEatWidgets**. Under **App** you should see HealthKit with **Background Delivery** ticked.
4. To use the real service: **Product** → **Scheme** → **Edit Scheme** → **Run** → **Build Configuration** → **Release**.
5. Plug in your iPhone, choose it at the top of the window and press the **▶** button. If the phone asks, turn on **Settings → Privacy & Security → Developer Mode**.
6. Do the [Real-iPhone test](#real-iphone-test) above. Also check: sign up and see if the keyboard offers the code from Mail; Sign in with Apple, including Hide My Email; Profile → Reminders → Enable, then send a test notification; airplane mode; deleting a test account.

### 9. Turn on crash reports
Done 2026-12-22: the Sentry projects `point-and-eat-web` and `point-and-eat-ios` exist with **Prevent Storing of IP Addresses** on, and the iPhone DSN is in `ios/App/Config/Shared.xcconfig`. Sentry collects crashes and app freezes only: no speed tracking, logs or screen recordings.

Still to do, for the website:
1. In Sentry, open **point-and-eat-web** → **Settings** → **Client Keys (DSN)** and copy the DSN.
2. In Vercel: your project → **Settings** → **Environment Variables**. Name `NEXT_PUBLIC_SENTRY_DSN`, paste the DSN, tick **Production**, **Save**.
3. **Deployments** → **⋯** next to the newest one → **Redeploy**.

### 10. When the app is on the App Store
- `src/lib/site/config.ts`: set `appStoreUrl` in `LAUNCH` to your App Store link. "Please update" opens it.
- In the app's **Admin** page → **iPhone app versions**, leave both boxes blank until you need them. "Minimum" blocks older versions, so use it only for a serious problem.

### 11. Privacy policy: set the date on the day it goes live
You approved the new Apple Health wording on December 23, 2026, and it is in `src/content/legal/privacy.md`, sections 2 and 8, on branch `ios-app`. A lawyer reviewed the policies before this change, not the new sentences. It must be live before the app is submitted.

- **The date and version are not changed yet.** The policy still says "Effective December 14, 2026 · Version 1.0". On the day you merge, ask Claude Code to "set the privacy policy date to today". One setting (`LEGAL` in `src/lib/site/config.ts`) is shared by all the legal pages, so the others will show the new date too unless it is split.
- **Tell existing users first if this counts as a material change.** Section 13 of the policy promises notice in the app or by email before material changes take effect. Ask your lawyer whether this one counts.
- **One word to show the lawyer:** the new text says the coach gets "your totals". It also gets today's workouts one by one (type, distance, minutes and calories), never from Strava.

Still worth asking the lawyer before prompt 3 adds payments: notice and consent rules for price changes, and whether to use Apple's standard license agreement or your own Terms.
