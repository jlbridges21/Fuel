# Point & Eat for iPhone: launch checklist

Do the steps in order. Each one says what to click, what to type and how to check that it worked. How the app is built is in [ios-architecture.md](ios-architecture.md). The text for the App Store is in [app-store/](../app-store/).

**Never paste a key marked "secret" into a chat or into the code.** Secret keys only ever go into Vercel, RevenueCat or your password manager.

| Part | Steps | Needs |
|---|---|---|
| A. Website and server | 1 to 3 | Nothing new. Do these now |
| B. Apple | 4 to 7 | The Apple Developer account (waiting for your D-U-N-S number) |
| C. Payments | 8 to 9 | Part B |
| D. App on your iPhone | 10 to 12 | Parts A to C |
| E. Submit | 13 to 17 | Everything above |

## Already done
- Database files up to `20261223000001_ios_native.sql`
- Prompts 1 and 2 merged and live
- Supabase: Resend as the email sender, and 6-digit code emails for sign-up and password reset. The two emails are saved in `brandkit/email/` if you ever need to paste them again (Supabase → Authentication → Emails → Templates)
- Sentry projects, and the website's and iPhone app's crash report addresses
- Privacy policy 1.1 with the Apple Health wording

---

# Part A. Website and server

## 1. Update the database
Do this **before** step 2. The website that is live now keeps working.

1. Go to **supabase.com/dashboard** → the Point & Eat project → **SQL Editor** → **New query**.
2. Open `supabase/migrations/20261224000001_launch_fixes.sql`, copy everything, paste it and press **Run**.
3. If you ever set up a new database, run every file in `supabase/migrations/` in the order of their names.

**Check:** it says "Success". Then run these one at a time in a new query:

```sql
select jobname, schedule, active from cron.job order by jobname;
select email, role, status from profiles where role <> 'user';
select email, grant_role, status from approved_emails where grant_role <> 'user';
```

- The first list must show four jobs: `fuel-cleanup`, `fuel-notifications`, `fuel-ops-automations` and `fuel-ops-digests`, all active. If one is missing, open `supabase/scheduled-jobs.sql`, replace `YOUR_APP_URL` with `https://app.pointandeat.com` and `YOUR_CRON_SECRET` with the value of `CRON_SECRET` in Vercel, and run it.
- The second and third lists must show only people you want as admins. Before this update, someone whose admin access had been taken away could have got it back by signing up again.

## 2. Merge and deploy
1. Tell Claude Code: "Merge ios-app into main and push". Vercel then publishes the website by itself.
2. Nothing changes for today's users. Their plan stays what it is, and the website never shows the plans screen.

**Check:** in Vercel → **Deployments**, the newest one says "Ready". Then open app.pointandeat.com, sign in, and log one meal with a photo.

## 3. Check the settings in Vercel
**vercel.com** → the Point & Eat project → **Settings** → **Environment Variables**, all for **Production**. Vercel only uses a new value after a new deployment: **Deployments** → **⋯** next to the newest → **Redeploy**.

| Name | Value | Needed |
|---|---|---|
| `NEXT_PUBLIC_APP_URL` | `https://app.pointandeat.com` | Yes |
| `NEXT_PUBLIC_ADMIN_URL` | `https://admin.pointandeat.com` | Yes |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | From Supabase → Project Settings → API Keys | Yes |
| `SUPABASE_SECRET_KEY` | The secret key on the same page | Yes |
| `SUPER_ADMIN_EMAIL` | Your own sign-in email | Yes |
| `ANTHROPIC_API_KEY` | From console.anthropic.com. Make sure the account has credit and automatic top-up | Yes |
| `OPENAI_API_KEY` | From platform.openai.com. Used for voice | Yes |
| `AI_DEFAULT_PROVIDER` | `anthropic` | Yes |
| `AI_BUDGET_PER_USER_USD` | `2` | Yes |
| `AI_SPEND_ALERT_USD` | The monthly total at which you want a warning, such as `25` | Yes |
| `USDA_API_KEY` | From fdc.nal.usda.gov. Without it, food search stops after a few searches an hour | Yes |
| `CRON_SECRET` | A long random text. The same one is in Supabase's scheduled jobs | Yes |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web notifications. Already set | Yes |
| `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `RESEND_WEBHOOK_SECRET`, `EMAIL_UNSUBSCRIBE_SECRET` | From resend.com. The last one is any long random text | Yes |
| `COMPANY_POSTAL_ADDRESS` | Only appears in marketing emails. Use a PO box, not your home | Before the first marketing email |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | Your support address | Yes |
| `NEXT_PUBLIC_SENTRY_DSN` | Website crash reports. Already set | Yes |
| `APPLE_TEAM_ID` | Step 4 | Yes |
| `APPLE_SIGNIN_KEY_ID`, `APPLE_SIGNIN_PRIVATE_KEY` | Step 5 | Yes |
| `APNS_KEY_ID`, `APNS_PRIVATE_KEY` | Step 5 | Yes |
| `REVENUECAT_API_KEY`, `REVENUECAT_WEBHOOK_AUTH` | Step 8 | **New.** Without the first, a purchase can't be confirmed |
| `FUEL_ENCRYPTION_KEY` | Leave as it is. Changing it breaks saved Garmin connections | Leave |
| `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET`, `STRAVA_WEBHOOK_VERIFY_TOKEN` | Leave blank. The iPhone app hides Strava until they are set | No |
| `AI_…_MODEL`, `STRAVA_RETENTION_DAYS`, `STRAVA_WEBHOOK_SUBSCRIPTION_ID`, `FUEL_APPLE_HEALTH_SHORTCUT_URL`, `FUEL_RETIRE_APPLE_HEALTH_SHORTCUT` | Leave as they are | No |

Delete `MONTHLY_AI_BUDGET_USD` if it is there. Never add `FUEL_MOCK_AI`.

**Check:** admin.pointandeat.com → **Settings** → **Integrations** shows what is set up. RevenueCat stays "Not configured" until step 8.

---

# Part B. Apple

## 4. Join, then register the app
1. When your D-U-N-S number arrives, enroll the company at **developer.apple.com/programs/enroll** as an **Organization** ($99 a year). Approval can take a few days.
2. **developer.apple.com/account** → **Membership details** → copy the **Team ID** (10 characters). It isn't secret. Add it in Vercel as `APPLE_TEAM_ID`, and give it to Claude Code for the app (step 10).
3. **Certificates, Identifiers & Profiles** → **Identifiers** → **+** → **App Groups** → **Continue**. Description `Point and Eat Shared`, identifier `group.com.pointandeat.shared` → **Register**.
4. **Identifiers** → **+** → **App IDs** → **App**. Description `Point and Eat`, Bundle ID **Explicit** `com.pointandeat.app`. Tick **App Groups**, **HealthKit**, **Push Notifications** and **Sign in with Apple** (as a primary App ID). Leave "Clinical Health Records" off → **Register**.
5. Again **+** → **App IDs** → **App**. Description `Point and Eat Widgets`, Bundle ID **Explicit** `com.pointandeat.app.widgets`. Tick **App Groups** only → **Register**.
6. Open each of the two App IDs → **App Groups** → **Configure** → tick `group.com.pointandeat.shared` → **Save**.

**Check:** the Identifiers list shows both App IDs, and each shows App Groups as enabled.

## 5. Make the two keys
A key file (`.p8`) can be downloaded **only once**. Keep each in your password manager.

1. **Keys** → **+**. Name `Point and Eat Sign in`. Tick **Sign in with Apple** → **Configure** → choose `com.pointandeat.app` → **Save** → **Register** → **Download**. Copy the **Key ID**.
2. **Keys** → **+**. Name `Point and Eat Push`. Tick **Apple Push Notifications service (APNs)** → **Configure** → **Sandbox & Production**, **Team Scoped** → **Register** → **Download**. Copy the **Key ID**. (If you can only choose one environment, choose Production.)
3. In Vercel add `APPLE_SIGNIN_KEY_ID` and `APNS_KEY_ID` (the two Key IDs), and `APPLE_SIGNIN_PRIVATE_KEY` and `APNS_PRIVATE_KEY`. For the last two, open the `.p8` file with TextEdit and paste **everything**, including the BEGIN and END lines. Then **Redeploy**.

**Check:** step 12 tests both on your phone.

## 6. Turn on Apple sign-in in Supabase
**Authentication** → **Sign In / Providers** → **Apple** → turn it on. **Client IDs**: `com.pointandeat.app`. Leave the secret key blank → **Save**.

**Check:** Apple shows as Enabled in the list.

## 7. App Store Connect: agreements and the app
1. **appstoreconnect.apple.com** → **Business** → accept the **Paid Apps Agreement**, and fill in the **bank account** and **tax forms**. Purchases don't work, not even in tests, until it says **Active**.
2. In the same place, answer the **Digital Services Act** question. If the app is sold only in the United States, you can say you are not selling in the EU.
3. **Apps** → **+** → **New App**. Platform **iOS**, name `Point & Eat: Calorie Counter`, language **English (U.S.)**, Bundle ID `com.pointandeat.app`, SKU `pointandeat-ios`, **Full Access** → **Create**.
4. Your app → **Monetization** → **Subscriptions** → create the group and the two subscriptions exactly as in `app-store/subscriptions.md`. Product IDs can never be changed. Set up the billing grace period there too.

**Check:** both subscriptions say **Ready to Submit**. "Missing Metadata" means a price, a text or the review picture is missing.

---

# Part C. Payments

## 8. RevenueCat
1. In App Store Connect → **Users and Access** → **Integrations** → **In-App Purchase** → **Generate In-App Purchase Key**. Name `RevenueCat`. Download the `.p8` and copy the **Key ID** and the **Issuer ID**.
2. **app.revenuecat.com** → create a project `Point & Eat` → **Apps & providers** → add an **App Store** app. Bundle ID `com.pointandeat.app`. Upload the `.p8`, and enter the Key ID and Issuer ID → **Save**.
3. **Product catalog** → **Products** → add `com.pointandeat.app.monthly` and `com.pointandeat.app.annual`.
4. **Entitlements** → **New** → identifier `full_access` → attach both products.
5. **Offerings** → **New** → identifier `default`. Add the package **Monthly** (`$rc_monthly`) with the monthly product, and **Annual** (`$rc_annual`) with the annual one. Make it the **current** offering.
6. **Project settings** → **General** → restore behavior: **Keep with original App User ID**. This stops one Apple subscription from unlocking several accounts.
7. In the App Store app's settings → **Apple Server to Server notification** → **Apply in App Store Connect** (Version 2). Turn **off** "Track new purchases from server-to-server notifications".
8. **API keys**: copy the **secret** key (starts with `sk_`; create a V1 one if you don't see it) into Vercel as `REVENUECAT_API_KEY`. The **public** key for the App Store app (starts with `appl_`) isn't secret: give it to Claude Code for step 10.
9. Make a long random text: open Terminal and run
   ```bash
   openssl rand -hex 32
   ```
   In Vercel, add it as `REVENUECAT_WEBHOOK_AUTH`.
10. **Integrations** → **Webhooks** → **Add**. URL `https://admin.pointandeat.com/api/webhooks/revenuecat`. **Authorization header value**: the same random text. Environment: production **and** sandbox. All events → **Save**.
11. In Vercel, **Redeploy**. Wait for "Ready".

**Check:** in RevenueCat, open the webhook → **Send test event**. It must say 200. In admin.pointandeat.com → **Settings** → **Integrations**, RevenueCat says "Configured".

Good to know: people who test through TestFlight buy with fake money, and get full access for free. Keep that group small.

## 9. Ask your lawyer
None of these stops you from testing.
- Does the Apple Health change in the privacy policy (version 1.1) need a notice to existing users? Section 13 promises one for material changes.
- The policy says the coach gets "your totals". It also gets today's workouts one by one (type, distance, minutes, calories), never from Strava. Is the wording fine?
- The subscription terms speak of limits per hour, day and month. The app has limits per minute, hour and month, and the pricing page mentions a daily one. Please choose one wording.
- Apple's standard license agreement, or your own Terms?

---

# Part D. The app on your iPhone

## 10. Open the project in Xcode
1. Give Claude Code your **Team ID** and the **`appl_`** key, and ask it to put them in. They go into `DEVELOPMENT_TEAM` in `ios/App/Config/Shared.xcconfig`, and `PE_REVENUECAT_KEY` in `ios/App/Config/Release.xcconfig`. Merge that before you continue.
2. Your project folder is on the Desktop, which iCloud syncs. That can make Xcode hang, so use a fresh copy outside iCloud. In Terminal, one after the other:
   ```bash
   git clone https://github.com/jlbridges21/Fuel.git ~/Developer/point-and-eat
   ```
   ```bash
   cd ~/Developer/point-and-eat && npm install && npm run ios:sync
   ```
   ```bash
   open ~/Developer/point-and-eat/ios/App/App.xcodeproj
   ```
3. **Xcode** → **Settings** → **Accounts** → **+** → sign in with your Apple Developer account.
4. Click the blue **App** at the top left → target **App** → **Signing & Capabilities** → tick **Automatically manage signing**, choose your team. Do the same for the target **PointEatWidgets**.

**Check:** no red text under either target.

## 11. Run it on your iPhone
1. **Product** → **Scheme** → **Edit Scheme** → **Run** → **Build Configuration** → **Release**, and on the **Options** tab set **StoreKit Configuration** to **None**.
2. Plug in your iPhone, choose it at the top and press **▶**. If the phone asks, turn on **Settings → Privacy & Security → Developer Mode**.

**Check:** the app opens and you can sign in with your own account.

## 12. Upload to TestFlight and test
1. At the top of Xcode choose **Any iOS Device (arm64)** → **Product** → **Archive**.
2. In the window that opens: **Distribute App** → **App Store Connect** → **Upload**. Leave the ticks as they are.
3. After 10 to 30 minutes: App Store Connect → your app → **TestFlight**. Create an **internal** group and add yourself. Install **TestFlight** on your iPhone and install the app from there.
4. Do the whole [real-iPhone test](#real-iphone-test).

If you change anything later, raise `CURRENT_PROJECT_VERSION` in `ios/App/Config/Shared.xcconfig` by one before the next archive (1 → 2 → 3).

---

# Part E. Submit

## 13. Make the reviewer's account
In Terminal, in the project folder:

```bash
node scripts/create-reviewer.mjs
```

It asks for the Supabase address, publishable key, secret key and a new password of at least 10 characters. It shows neither the secret key nor the password while you type, and saves neither. It only ever touches the account it made itself.

**Check:** sign in as `appreview@pointandeat.com` on your iPhone. Home shows meals, Plan shows 50 free scans, and one photo scan works. Then run the script again, so the reviewer starts with all 50.

## 14. Fill in the listing
Open `app-store/` and copy across:
- `listing.md`: name, subtitle, promotional text, description, keywords, category, web addresses and copyright
- `screenshots/6.9-inch/`: drag all seven into the 6.9-inch box, in order. The folders for 6.5 and 6.3 inches are there if Apple asks
- `age-rating.md` and `privacy-labels.md`: under App Information and App Privacy
- `review-notes.md`: contact details, sign-in, notes and the meal photo
- **Pricing and Availability**: price **Free**, country **United States**

**Check:** no yellow warning when you press **Save**. To check changed text against Apple's limits: `node scripts/check-app-store.mjs`.

## 15. Submit
1. On the version page → **Build** → **+** → choose the build you tested.
2. **In-App Purchases and Subscriptions** → select **both** subscriptions. This box is only there the first time, and forgetting it is a common reason for rejection.
3. **App Store Version Release** → **Manually release this version**.
4. **Add for Review** → **Submit for Review**. Most answers come within one or two days.

While you wait, leave the website, the AI keys and the reviewer account alone. If Apple rejects it, paste their message to Claude Code before you answer.

## 16. Release
1. When the status is **Pending Developer Release**, press **Release This Version**. It can take up to a day to appear.
2. Buy the monthly plan yourself with real money, check that it unlocks, then cancel it in **Settings → your name → Subscriptions**.
3. After the review: `node scripts/create-reviewer.mjs --remove` deletes the reviewer account. Make it again before the next version.

**Check:** the purchase shows up in RevenueCat and in admin.pointandeat.com under your account.

## 17. Switch the website to the App Store
Only when the app can be downloaded. In `src/lib/site/config.ts` change

```ts
  status: "beta",
  appStoreUrl: null,
```

to

```ts
  status: "live",
  appStoreUrl: "https://apps.apple.com/us/app/id0000000000",
```

with your app's real link (App Store Connect → your app → **App Information** → **View on App Store**). Then merge and push. That one change switches every download button, the /download page, the pricing page, search results, and the "Please update" button in the app.

**Check:** pointandeat.com shows "Download on the App Store", and it opens your app.

---

# How to undo things

| Problem | What to do |
|---|---|
| The website breaks after a deployment | Vercel → **Deployments** → the last good one → **⋯** → **Instant Rollback**. Leave the database as it is: the older website works with it |
| A bad app version is out | An App Store version can't be taken back. App Store Connect → **Pricing and Availability** → remove the United States, which stops new downloads. Fix it, raise the version, and ask Apple for an expedited review |
| Old app versions must stop working | app.pointandeat.com → **Admin** → **iPhone app versions** → **Minimum**. People see "Please update". Only for serious problems, and only once the new version can be downloaded |
| Purchases go wrong | App Store Connect → **Subscriptions** → each plan → **Availability** → remove from sale. People who already pay keep their plan |
| One person paid but has no access | admin.pointandeat.com → **Users** → the person → **Billing** → **Sync with RevenueCat** |
| AI costs too much | app.pointandeat.com → **Admin** → AI settings → lower the limit per person |
| A key leaked | Make a new one where it came from, change it in Vercel, redeploy, then delete the old one |

---

## Real-iPhone test

About 40 minutes, with the TestFlight build from step 12. Use a test account made with a second email address. Write down anything that differs.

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
14. **Sign-up.** Make a new account with email. Does the keyboard offer the code from Mail? Then make one with Sign in with Apple and Hide My Email.
15. **Plans.** Profile → Plan → See plans. Both plans show the right prices. Close it with the X: nothing is lost.
16. **Buy.** Choose Monthly. TestFlight uses fake money, and Apple's sheet says so. The plan is active within a few seconds, and Profile → Plan shows the renewal date.
17. **Restore.** Delete the app, install it again, sign in: the plan is still there. Then try Restore Purchases with a *different* Point & Eat account: it must say the subscription belongs to another account, and not unlock.
18. **Cancel and expiry.** Profile → Plan → Manage Subscription → cancel. The plan stays until the end date. In TestFlight a month lasts about a day, so look again the next day: it says the subscription ended, and search, barcode and manual logging still work.
19. **Delete accounts.** Delete the Sign in with Apple account in the app. In Settings → your name → Sign in with Apple, Point & Eat should be gone.
20. **Signed out.** Sign out. The widgets show no numbers, and Siri says to sign in first.

## What was checked

On December 23, 2026, on branch `ios-app`:

| Check | Result |
|---|---|
| Typecheck and lint | No errors |
| Unit tests | 487 of 487 pass |
| Swift tests | 30 of 30 pass (offline queue, retries, Health, widgets). One more is the test store itself, which is started by hand |
| Database tests | All pass, including running the new migration twice |
| Browser tests | 112 of 112 pass |
| Website build, admin included | Builds. No secrets found in the browser files |
| Release archive, unsigned | Succeeds with no errors, with a stand-in RevenueCat key. Without a key it stops on purpose |
| Size | 22 MB installed |
| Scrolling | 57 to 61 frames a second on Home, Progress, Restaurants and Profile |
| Memory | About 40 MB for the app and 175 MB for its pages. It stays the same after opening the main screens three times over |

**Verified** means tried by hand in the Simulator against the local test servers, tested automatically, or both. **Not verified** means it needs a real iPhone or a real account; the last column says which test covers it.

| Feature | Status | How, or why not |
|---|---|---|
| **Prompt 1** | | |
| Sign up, email code, sign in, forgot password | Verified | By hand and browser tests. Real emails work on the live website |
| Staying signed in, sign out, one person's data never shown to the next | Verified | By hand, browser and database tests |
| Sign in with Apple | **Not verified** | Tested up to Apple's own window. Needs steps 4 to 6. Test 14 and 19 |
| Setup questions, goals, Home, Progress, Coach, Profile | Verified | Every screen, light and dark, large text, smallest and largest iPhone |
| Offline viewing and offline logging | Verified | Food and water added with no connection each arrived exactly once |
| AI permission, limits per person, monthly alert | Verified | By hand, browser and database tests |
| Real AI answers | **Not verified** in the app | Tests use a stand-in, so they cost nothing. The live website uses the real one. Test 2 and 3 |
| Reminders and notifications | **Not verified** | Sending is tested, delivery by Apple needs step 5. Test 5 |
| Account deletion, data export | Verified | By hand and browser tests |
| Crash reports | Verified in part | Personal details are removed (tested). A real crash report needs a signed app |
| "Please update" screens | Verified | Browser tests |
| **Prompt 2** | | |
| Tab bar, back swipe, transitions, pull to refresh | Verified | By hand |
| Haptics | **Not verified** | The Simulator has none. Test 4 |
| Camera for food, label and barcode | Verified with a stand-in picture | A real camera, flash and zoom need test 2 and 3 |
| Choosing photos, location removed | Verified | The uploaded file was inspected |
| Snap and go, retries, no double meals | Verified | By hand and automatic tests. With a locked phone: test 5 |
| Undo | Verified | The exact entry comes back |
| Apple Health | Verified in the Simulator | In the background and with Apple Watch: test 7 and 8 |
| Home Screen widgets | Verified | By hand |
| Lock Screen widgets | **Not verified** on a Lock Screen | The Simulator can't add them. Test 9 |
| Siri, Shortcuts, Control Center | Verified from Spotlight and Control Center | By voice and with the Action Button: test 11 and 12 |
| VoiceOver | Verified in part | Names and order were read, not listened to. Test 13 |
| Time zones and midnight | Verified | By hand and automatic tests |
| **Prompt 3** | | |
| Plans screen, prices from the App Store, closing it | Verified | Apple's local test store |
| Buying, cancelling Apple's sheet, failure, no connection, waiting for approval | Verified | Apple's local test store and a stand-in for RevenueCat |
| Access right after buying, with the webhook late or missing | Verified | The same, and browser tests |
| Renewal, cancellation, expiry, refund, billing retry, grace period, changing plan | Verified | The same |
| Restore, and a subscription that belongs to another account | Verified | The same. With real servers: test 17 |
| Complimentary accounts keep access | Verified | Unit and database tests |
| Scans left, Manage Subscription, renewal date | Verified in part | The screen is verified. Apple's own subscription page needs test 18 |
| Real purchases through Apple and RevenueCat | **Not verified** | Needs steps 7 and 8. Test 16 to 18 |
| Launch screen, start, light and dark | Verified | Filmed. The start no longer shows black. Speed: test 1 |
| iPhone Duo | Verified | Closed and open. Half open wasn't tried |
| Reviewer account script | Verified | On the test servers: make, refresh, remove, and refusing other people's accounts |
| Listing, screenshots, review notes | Verified | Lengths and sizes checked by script, every picture looked at |
| Uploading, TestFlight | **Not verified** | Needs your Apple account. Step 12 |

## Known issues
- Start speed could only be measured in the Simulator on a very busy Mac: 2 to 7 seconds, much of it iOS loading its own parts. Our own code never held up the start. Step 1 of the real-iPhone test decides this. Siri from a fully closed app is step 11.
- iOS decides when to wake the app for Health. Steps and active energy arrive at most hourly.
- Apple never says whether reading Health was refused, so the screen can only say that data may be missing.
- The daily cleanup checks each person's 200 oldest stored photos for leftovers per run, so a very large backlog takes several days.
- On account deletion, emails already sent stay in Resend's own logs (its API cannot delete them). A late RevenueCat event may still arrive for a deleted user id.
- The offline notice relies on iOS reporting "no connection". On Wi-Fi without internet, saved data still shows but the notice may not.
- The softer update reminder covers the bottom of the sign-in screen until "Later" is tapped.
- If Apple can't be reached during deletion, the account is still deleted and the failure is recorded in the error log.

- iPhone Duo, closed: a narrow strip on the right stays empty, so nothing sits under the camera and clock.
- The coach stays free after the free scans run out, within the monthly AI limit.
- If RevenueCat can't be reached right after a purchase, the app says it is still confirming, and unlocks as soon as the server hears about it.
