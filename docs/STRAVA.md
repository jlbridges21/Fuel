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
7. Download the official "Connect with Strava" button and "Powered by Strava"
   logos from <https://developers.strava.com/guidelines> and save them as
   `public/brand/strava/btn_strava_connect_with_orange.svg`,
   `public/brand/strava/api_logo_pwrdBy_strava_horiz_orange.svg` and
   `public/brand/strava/api_logo_pwrdBy_strava_horiz_white.svg`. Until then a
   text version in Strava orange is shown.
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
- **Retention** (§6.2): Strava rows are deleted after `STRAVA_RETENTION_DAYS`
  (default 7) by the daily cleanup job. This means older Strava days lose their
  workout-based goal increase. Ask developers@strava.com if a longer period is
  allowed for showing an athlete's own workouts back to them.
- **Deletion**: disconnecting revokes access at Strava and deletes all Strava
  data immediately; a Strava "deauthorize" or "activity deleted" webhook does
  the same; account deletion revokes too.
- **Only the athlete's own data**, shown only to them. Titles, descriptions,
  routes and photos are never stored. Admin pages show connection status only.
- **Attribution**: "Powered by Strava", a "View on Strava" link on each
  workout, and Garmin named when a Strava workout was recorded on a Garmin device.
