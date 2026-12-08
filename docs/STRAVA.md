# Strava integration — owner setup and compliance notes

Fuel can import workouts from Strava (ideal for Apple Watch users: Apple Watch →
Strava → Fuel, automatically). The code ships **dormant**: until the three
required environment variables are set, the app shows Strava as "coming soon"
and nothing else changes. Garmin, Apple Health and manual tracking are unaffected.

## Cost gate (verified 2026-11-28)

- Strava's developer docs say a Strava subscription is a prerequisite for creating
  an API application, and the API Policy (effective June 1, 2026, §3.3) says
  Standard-tier apps require the developer (or specified end users) to **keep** an
  active subscription. No free developer option is documented.
- Athletes who connect (e.g. your dad) don't need a paid subscription, as far as
  the docs show. A free Strava account can sync Apple Watch workouts.
- New apps allow **1** connected athlete. You can raise it yourself to 10 in the
  Strava API settings; more than 10 needs Strava's review.

So turning this on means paying for a Strava subscription. Nothing was purchased.

## Turning it on (when you decide to)

1. Subscribe to Strava on the account that will own the app.
2. Go to <https://www.strava.com/settings/api> and create an app:
   - Website: your Fuel URL
   - **Authorization Callback Domain**: your Fuel domain only, e.g. `fuel-omega-ashy.vercel.app`
3. If two people will connect, raise the athlete capacity to 10 on that page.
4. In Vercel → Settings → Environment Variables add `STRAVA_CLIENT_ID`,
   `STRAVA_CLIENT_SECRET`, `STRAVA_WEBHOOK_VERIFY_TOKEN` (any random string),
   then redeploy.
5. Run the new migration `supabase/migrations/20261130000001_strava.sql` in the
   Supabase SQL editor.
6. Open Fuel → Profile → Admin → Health → **Strava setup** → **Create webhook**.
7. Official Strava artwork (unmodified, from
   <https://developers.strava.com/guidelines>, downloaded 2026-12-08) is in
   `public/brand/strava/`: the orange and white "Connect with Strava" buttons
   and the orange and white horizontal "Powered by Strava" logos.
   Set `NEXT_PUBLIC_SUPPORT_EMAIL` in Vercel: Strava requires a support contact,
   which the public privacy policy at `/privacy` shows.
8. Test with one account (Profile → Integrations & activity → Strava). Once a
   workout arrives, set `FUEL_RETIRE_APPLE_HEALTH_SHORTCUT=1` to retire the
   Apple Health Shortcut for new users.

## How it works

- OAuth with a single-use, server-stored state; tokens encrypted (AES-256-GCM)
  and refreshed automatically. Fuel never sees Strava passwords.
- Connecting imports recent workouts (up to 30 days, limited by retention);
  webhooks deliver new/updated/deleted workouts; opening the app catches up
  (at most every 20 minutes); "Sync now" works any time.
- Every Strava sport type is imported (unknown ones as "Other"). Missing calories
  are estimated by Fuel's existing exercise engine.
- The same session from Garmin and Strava counts once (Strava's copy names the
  Garmin activity it came from; otherwise start time, activity and duration are
  matched). Manual entries go through the existing duplicate review.
- Only the selected primary source drives activity calorie adjustments.

## Data rules followed (Strava API Agreement / Policy, June 2026)

- **No AI** (§5.3, §5.10): Strava workouts, manual entries reconciled against
  them and Strava-based goal adjustments are removed before building AI Coach
  and weekly AI summary inputs (`withoutStrava` in `src/lib/health/context.ts`).
  Fuel Run (which uses AI for plan explanations, race briefings and reviews)
  never reads Strava workouts at all: no matching, volume, predictions or
  records from them. Any leftover Fuel Run rows derived from Strava are deleted
  by the daily cleanup, on disconnect and on activity deletion
  (`deleteStravaRunResults`).
- **Privacy policy and support** (§2.1, §2.4, §7.2, §7.3): public page at
  `/privacy`, linked from sign-in, sign-up, Profile → Privacy and the Strava
  page; support email from `NEXT_PUBLIC_SUPPORT_EMAIL`.
- **Retention** (§5.5, §6.2, §6.4): Strava rows are deleted after
  `STRAVA_RETENTION_DAYS` (default 7) by the daily cleanup job, and nothing
  derived from them (such as a day's activity bonus or a "goal met" flag) is
  stored. Past that limit, a day whose activity source was Strava is flagged
  `expired` by the adjustment engine (`stravaExpiredOnOrBefore` in
  `src/lib/activity/adjust.ts`) using only the user's own settings and the
  date. If the day is over its base goal it shows as "Not judged" — a hollow
  calendar dot, no Health Score for calories or macros — instead of "missed";
  met and under-goal days keep their outcome. Garmin and Apple Health days are
  unaffected. To keep Strava-based bonuses longer, Strava's written permission
  (developers@strava.com) would be needed first.
- **Deletion**: disconnecting revokes access at Strava and deletes all Strava
  data immediately; a Strava "deauthorize" or "activity deleted" webhook does
  the same; account deletion revokes too.
- **Only the athlete's own data**, shown only to them. Titles, descriptions,
  routes and photos are never stored. Admin pages show connection status only.
- **Attribution**: "Powered by Strava", a "View on Strava" link on each
  workout, and Garmin named when a Strava workout was recorded on a Garmin device.

## Requesting more than 10 athletes

Self-serve capacity tops out at 10 (strava.com/settings/api). Beyond that, apply
through Strava's Developer Program form:
<https://share.hsforms.com/1VXSwPUYqSH6IxK0y51FjHwcnkd8> (linked from
<https://developers.strava.com/docs/rate-limits/>). Include screenshots of every
place Strava data appears in Fuel and of the "Connect with Strava" button. Strava
says it raises limits for apps approaching capacity, at its discretion.

