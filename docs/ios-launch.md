# Point & Eat for iPhone: launch guide

Prompt 1 of 3 built the foundation described here, on branch `ios-app`. Prompt 2 adds the native experience (camera, background scanning, Apple Health, widgets, Siri). Prompt 3 adds payments, final QA and the App Store package. Nothing on this branch has been pushed, deployed or run against production.

**Owner: jump to [Owner steps](#owner-steps).**

## How it works

| Topic | Decision |
|---|---|
| App type | Capacitor 9 with every screen bundled inside the app. It never loads the live website (`server.url` is not used). |
| One codebase | `npm run ios:web` copies `src/` to `.ios-build/`, leaves out server code, admin, marketing and web-only pages, and exports static files to `ios-web/`. The normal `npm run build` is untouched. Code checks `NATIVE` (`src/lib/native/flag.ts`). |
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

### For the next two sessions
- **Widgets** may read the shared Keychain session but must not refresh it. Supabase replaces the refresh token on each use, so a widget refreshing it would sign the app out. Have the app save what the widget shows.
- **Payments**: account deletion already warns that an Apple subscription continues and links to where it is cancelled. Call RevenueCat's `logIn` with the Supabase user id.
- **Privacy labels** (App Store Connect) and `PrivacyInfo.xcprivacy` must be updated when Apple Health or purchases are added.
- Keep internal `fuel` names (storage keys, env vars, the health crypto salt). Renaming them breaks existing data.

### Commands
| To | Run |
|---|---|
| Start the local stack, then the app server | `npm run stack` and `npm run dev:e2e` (two Terminal tabs) |
| Rebuild the pages and the Simulator app | `npm run ios:build` |
| Copy new pages into Xcode only | `npm run ios:sync` |
| Test | `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:db`, `npm run test:e2e` |

The browser tests expect a freshly started local stack. Addresses ending in `@codes.test` need an emailed code; read it at `http://127.0.0.1:54321/test/mailbox?kind=signup&email=…`.

## What was checked

On December 22, 2026:

| Check | Result |
|---|---|
| Typecheck and lint | No errors (lint has 31 older-style warnings) |
| Unit tests | 444 of 444 pass |
| Database tests | All pass, including parallel requests against one person's AI limit and running the new migration twice |
| Browser tests | 73 of 73 pass. They cover emailed codes, token access, other-origin blocking, disabled accounts, AI permission, the per-person limit, Apple push, both kinds of deletion, and the app's real pages with stand-ins for the native parts (`tests/e2e/ios-app.spec.ts`) |
| Website build, admin included | Builds. No secrets in the browser files |
| iPhone app, Debug | Builds and runs in the Simulator |
| iPhone app, Release | Builds for iPhone unsigned with placeholder Supabase values, and stops with a clear message when they are blank |

The "camera turns fully off" failure was a real bug: the camera was kept on standby for ten minutes everywhere, when only the installed web app needs that. It now switches off.

**By hand in the Simulator (iPhone 18 Pro, local stack), looking at screenshots:** sign-up with a code including a wrong one; onboarding; AI permission, "Not now"; logging food; closing and relaunching; opening offline with everything still there; logging offline, which later synced exactly once; turning on notifications and tapping one with the app closed (opened Progress); CSV export through the share sheet; password reset with a code; sign-out; account deletion (wrong password refused, the right one removed the account and all local files); the "Please update" and softer reminder screens; dark mode. No sign-in tokens were found in the app's files.

## Not verified, and why

| What | Why |
|---|---|
| Anything on a real iPhone, including start speed, email code AutoFill from Mail, and Keychain sharing | No Apple Developer signing on this Mac |
| Real Sign in with Apple | Needs the Apple Developer setup and a signed-in Apple Account. The app reaches Apple's own prompt; the rest was tested with a stand-in for Apple's servers |
| Push delivered by Apple | Needs the APNs key. Tested against a local stand-in and with the Simulator's own notifications |
| Real emails and Supabase's production settings | Production was not touched |
| Scanning a real barcode or photographing a meal in the app | The Simulator has no camera. Prompt 2 replaces this screen with a native camera |
| Sentry receiving a report | Needs the DSN |
| Real AI answers and costs | Tests use fake AI so they cost nothing |

## Known issues
- `main` gained commit `acfd293` after this branch started. Merging conflicts in one file, `src/app/(app)/profile/help/page.tsx`: keep both changes. Its new Open Food Facts credit then appears in the iPhone app too.
- The main folder has another session's uncommitted edits to `privacy.md`, `consumer-health-data-privacy.md`, `src/lib/site/config.ts` and `content.ts`. They will conflict with this branch, whose text is newer.
- The daily cleanup checks each person's 200 oldest stored photos for leftovers per run, so a very large backlog takes several days.
- On account deletion, emails already sent stay in Resend's own logs (its API cannot delete them). A late RevenueCat event may still arrive for a deleted user id.
- The offline notice relies on iOS reporting "no connection". On Wi-Fi without internet, saved data still shows but the notice may not.
- The softer update reminder covers the bottom of the sign-in screen until "Later" is tapped.
- If Apple can't be reached during deletion, the account is still deleted and the failure is recorded in the error log.

## Owner steps

Do these in order. Steps 1 to 5 put the server side live; steps 6 to 10 are for the iPhone app.

### 1. Merge the code
Ask Claude Code: "Merge main into ios-app, fix the conflict in the help page keeping both sides, run all tests, then merge ios-app into main, but don't push yet." If other work is unsaved in the main folder, finish or commit that first.

### 2. Update the database (before deploying)
1. Go to **supabase.com/dashboard** and open the Point & Eat project.
2. Left menu → **SQL Editor** → **New query**.
3. Two earlier files must already have been run: `20261212000001_open_signup_plans_waitlist.sql` and `20261214000001_admin_platform.sql`. If you aren't sure, run each again in that order; running them twice is safe.
4. Open `supabase/migrations/20261222000001_ios_foundation.sql`, copy everything, paste it, and press **Run**. You should see "Success". The website that is live now keeps working.

### 3. Set up Apple (needs the paid Apple Developer Program)
1. Go to **developer.apple.com/account**. Under **Membership details**, copy your **Team ID** (10 characters).
2. Go to **Certificates, Identifiers & Profiles** → **Identifiers** → **+** → **App IDs** → **Continue** → **App** → **Continue**.
   - Description: `Point and Eat`
   - Bundle ID: **Explicit**, `com.pointandeat.app`
   - Tick **Push Notifications** and **Sign in with Apple** (leave it as a primary App ID).
   - **Continue** → **Register**.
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
3. Deploy (push `main`, or ask Claude Code to).
4. Open the app's **Admin** page → AI settings, and check that the per-person limit is $2 and the alert amount is what you want.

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
1. In Supabase: **Project Settings** → **API Keys**. Copy the **Publishable** key (or the older **anon public** key). Never use a **secret** or **service_role** key here. Under **Data API**, copy the **Project URL**.
2. In `ios/App/Config/Release.xcconfig`, fill in these two lines. Write the address with `/$()/` in place of `//`, or Xcode cuts it off:
   ```
   PE_SUPABASE_URL = https:/$()/YOURPROJECT.supabase.co
   PE_SUPABASE_KEY = your publishable key
   ```
3. In `ios/App/Config/Shared.xcconfig`, set `DEVELOPMENT_TEAM = ` to your Team ID.

### 8. Try it on your iPhone
1. In Terminal, in the project folder:
   ```bash
   npm run ios:sync
   ```
   ```bash
   open ios/App/App.xcodeproj
   ```
2. **Xcode** → **Settings** → **Accounts** → **+** → sign in with your Apple Developer account.
3. Click the blue **App** at the top left → target **App** → **Signing & Capabilities** → tick **Automatically manage signing** and choose your team.
4. To use the real service: **Product** → **Scheme** → **Edit Scheme** → **Run** → **Build Configuration** → **Release**.
5. Plug in your iPhone, choose it at the top of the window and press the **▶** button. If the phone asks, turn on **Settings → Privacy & Security → Developer Mode**.
6. Check: sign up and see if the keyboard offers the code from Mail; Sign in with Apple, including Hide My Email; Profile → Reminders → Enable, then send a test notification; airplane mode; deleting a test account.

### 9. Turn on crash reports
1. At **sentry.io**, create a project of type **React**. Copy its DSN from **Settings → Projects → (project) → Client Keys (DSN)** into Vercel as `NEXT_PUBLIC_SENTRY_DSN`, then redeploy.
2. Create a second project of type **iOS** (or reuse the first) and put its DSN in `ios/App/Config/Shared.xcconfig` as `PE_SENTRY_DSN`, again writing `/$()/` in place of `//`.
3. In each project: **Settings → Security & Privacy** → turn on **Prevent Storing of IP Addresses**.

### 10. When the app is on the App Store
- `src/lib/site/config.ts`: set `appStoreUrl` in `LAUNCH` to your App Store link. "Please update" opens it.
- In the app's **Admin** page → **iPhone app versions**, leave both boxes blank until you need them. "Minimum" blocks older versions, so use it only for a serious problem.

### 11. Ask a lawyer to confirm
The policies describe what the app does, but a lawyer has not reviewed them.
- That **Point & Eat, LLC** is registered exactly like that, and in which state. The Terms use Mississippi law.
- A mailing address for the policies and marketing emails. None is shown today (`COMPANY.address` in `src/lib/site/config.ts`).
- The liability limit (12 months of payments or $100, whichever is greater), and that there is no arbitration, class-action or court-location clause.
- The health and "not medical advice" wording, and the 18+ rule.
- Which health-privacy laws apply (such as Washington's My Health My Data Act) and whether the separate notice is enough.
- What your Anthropic and OpenAI agreements say about keeping and training on data, and where every service stores data.
- How long deleted data can stay in backups. Check this with Supabase as well.
- Notice and consent rules for price changes, before payments are added in prompt 3.
- Whether to use Apple's standard license agreement or your own Terms.
- The use of other companies' names, such as restaurants and Strava, and any trademark claim to "Point & Eat".
