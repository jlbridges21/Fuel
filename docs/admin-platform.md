# Point & Eat admin platform (admin.pointandeat.com)

The founder and staff back office: business dashboards, users, billing, segments, email and push automations, broadcasts, digests and reports. It runs in the same Next.js deployment as the app and the marketing site.

## Architecture

```
 browser ──► admin.pointandeat.com ──► src/proxy.ts ──rewrite /x → /ops/x──► src/app/ops/(console)/x  (pages, client components)
                                         │                                           │ fetch
                                         └── /api/* not rewritten ◄──────────────────┘
                                                  │
     src/app/api/ops/**        role-checked admin APIs (requireStaff / requireOwner, audited writes)
     src/app/api/webhooks/**   RevenueCat + Resend (secret / Svix signature verified)
     src/app/api/cron/**       automations (5 min) + admin digests (hourly), CRON_SECRET
     src/app/api/events        app → product events (allow-listed, rate limited)
                                                  │ service role
                                        Supabase Postgres
     events · user_facts (materialized) · subscriptions · revenue_transactions · message_log
     automation_* · broadcasts · saved_segments · admin_audit_log · ops_state · …
```

- **Hosts** (src/lib/site/hosts.ts): `pointandeat.com` → marketing site, `admin.*` → admin, everything else → the app. Locally: `http://admin.localhost:3000`.
- **Sign-in**: cookies are per host, so the admin has its own `/login` (password or magic link). The shared `/auth/callback` finishes magic links on the admin host.
- **Roles** (`profiles.role`): `super_admin` = **Owner** (everything), `staff` = **Staff** (dashboards, users, support, resend account emails, unsubscribe someone). Everyone else gets a 403. Pages hide owner-only areas; every API checks again on the server.
- **Audit log**: every admin write and every CSV export lands in `admin_audit_log` (who, role, action, target, before/after, reason, IP). Owners see it at Settings → Audit log.
- **No individual health data**: the admin never reads food, weight, body, photo, coach or health-profile rows. Meals appear only as "Meal logged" events with a time; dashboards use counts computed in SQL. `tests/unit/ops-privacy.test.ts` fails the build if admin code names those tables.

## Data model (migration `supabase/migrations/20261214000001_admin_platform.sql`)

| Table / view | What it holds |
| --- | --- |
| `events` | Product events (catalog below). Counts and timestamps only. |
| `user_facts` (materialized view) | One row per user: plan, scans used/remaining, activity, subscription, MRR, LTV, push/email status, attribution, AI cost. Refreshed every 10 minutes by the automations job; `user_facts_for(uuid)` computes one user fresh. |
| `user_attribution`, `marketing_spend` | First-touch UTM/referrer/landing page per user; ad spend entered by owners (CAC). |
| `revenuecat_events`, `subscriptions`, `revenue_transactions` | Raw billing webhooks, current subscription state, every charge/refund (gross, store fee, net). |
| `email_templates`, `email_preferences`, `email_suppressions`, `message_log` | Templates, marketing opt-in, bounces/complaints, every email and push sent. |
| `automation_flows`, `automation_flow_versions`, `automation_enrollments`, `automation_step_runs`, `broadcasts` | Flow drafts, immutable published versions, who is where in each flow, each step taken, one-off sends. |
| `saved_segments` | Reusable audience rules. |
| `admin_audit_log`, `admin_notification_settings`, `ops_state` | Audit trail, each person's digest/alert settings, job cursors and settings. |

All of these are server-only: RLS is on with no policies, and the SQL functions are executable by the service role only.

## Event catalog

Defined in `src/lib/events.ts`.

| Event | Recorded by |
| --- | --- |
| `signed_up`, `onboarding_completed` | Database triggers on `profiles` |
| `meal_logged` (method only), `push_enabled`, `push_disabled` | Database triggers on `food_entries` / `push_subscriptions` |
| `scan_completed` {feature, scan_number}, `trial_limit_warning` (10 left), `trial_limit_reached` | `src/lib/ai/run.ts` after a counted scan |
| `paywall_viewed` {placement} | Server when the trial-ended message is shown; the native app can also post it |
| `app_opened` | App shell, once per local day, via `POST /api/events` |
| `install` {install_source} | Native app (later) via `POST /api/events` |
| `subscription_started`, `trial_converted`, `subscription_renewed`, `subscription_cancelled`, `subscription_uncancelled`, `billing_issue`, `subscription_expired`, `subscription_product_changed`, `refunded` | RevenueCat webhook |
| `cancellation_reason` | Cancellation survey page |
| `email_*`, `push_sent`, `push_clicked` | Sending code and the Resend webhook |

## Condition grammar (segments and if/else branches)

One JSON grammar (`src/lib/ops/conditions.ts`):

- `{"type":"group","op":"and"|"or","conditions":[…]}`
- `{"type":"fact","field":"scans_used","operator":"gte","value":10}` — fields are the whitelisted `user_facts` columns; operators `eq neq gt gte lt lte between in not_in is_set is_not_set contains`.
- `{"type":"event","event":"app_opened","operator":"did_not","within_days":3}` — also `count_gte` / `count_lte` with `count`.
- `{"type":"segment","segment_id":"…","negate":false}`
- Automations only: `{"type":"message","check":"opened_previous"}` and `{"type":"enrollment_event","event":"trial_converted","operator":"did"}`.

Segments compile to SQL inside Postgres (`ops_rule_sql`): fields are whitelisted, values are quoted literals, numbers and dates are cast, so rules can't inject SQL. Automations evaluate the same grammar in TypeScript against one user's fresh facts.

## How the automation engine schedules and deduplicates

`GET /api/cron/automations` runs every 5 minutes:

1. Refreshes `user_facts` when it's more than 10 minutes old.
2. Reads new `events` after a stored cursor and enrolls users into **active** flows whose trigger matches. On the very first run the cursor starts at the newest event, so old history never triggers sends. Segment, inactivity and time-based triggers are checked each run.
3. Claims due enrollments with `ops_claim_due_enrollments` (`FOR UPDATE SKIP LOCKED` plus a lease), so overlapping runs never process the same person twice.
4. Advances each enrollment: waits set `next_run_at`; branches evaluate rules; sends go through `sendEmail` / `sendPush` with an idempotency key `enrollment:node:attempt` (unique in `message_log`). Each step is written to `automation_step_runs` (unique per enrollment+node+attempt).
5. Before a **marketing** send it checks unsubscribe and suppression, the frequency cap (default 3 emails and 1 push per rolling 7 days) and quiet hours (default 09:00–20:00 in the user's time zone). A blocked send is deferred, then skipped after the hold limit (Settings → Sending & billing defaults).
6. Users who hit the flow's goal (e.g. `trial_converted`) exit as `goal_met`.
7. Processes due broadcasts in batches with whatever time is left.

Publishing a flow makes an immutable version. People already in a flow finish on the version they started. All seeded flows ship **paused**: nothing sends until an owner presses Activate.

## Environment variables

Add these in Vercel → Project → Settings → Environment Variables (Production), then redeploy. Missing ones show as "Not configured" in Settings → Integrations; nothing crashes.

| Variable | Needed for | Where to get it |
| --- | --- | --- |
| `NEXT_PUBLIC_ADMIN_URL` | Links to the admin | `https://admin.pointandeat.com` |
| `RESEND_API_KEY` | Sending email | resend.com → API Keys → Create (Sending access) |
| `EMAIL_FROM` | Sender | e.g. `Point & Eat <hello@mail.pointandeat.com>` on your verified Resend domain |
| `EMAIL_REPLY_TO` | Replies | e.g. `support@pointandeat.com` |
| `RESEND_WEBHOOK_SECRET` | Delivery/open/click/bounce tracking | Resend → Webhooks → Add endpoint `https://admin.pointandeat.com/api/webhooks/resend`, all email events → copy the signing secret (`whsec_…`) |
| `EMAIL_UNSUBSCRIBE_SECRET` | Signing unsubscribe links | `openssl rand -hex 32` (never change it once emails are out, or old links stop working) |
| `COMPANY_POSTAL_ADDRESS` | Marketing email footer (CAN-SPAM). Marketing email is held until set. Shown only in real marketing emails, never in account emails, previews, tests or the admin | On one line. A PO box or a registered private mailbox is allowed and keeps a home address private |
| `REVENUECAT_WEBHOOK_AUTH` | Billing webhook | Any long random string; paste the same value in RevenueCat → Project → Integrations → Webhooks → Authorization header |
| `REVENUECAT_API_KEY` | Confirms iPhone purchases (required), and the "Sync with RevenueCat" button | RevenueCat → Project → API keys → Secret API key (`sk_…`, used with the REST v1 subscribers endpoint) |

Already configured and reused: `CRON_SECRET`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` (push), the Supabase keys and `SUPER_ADMIN_EMAIL`.

## Go-live steps

1. **Database**: in the Supabase SQL editor run `supabase/migrations/20261214000001_admin_platform.sql`. It needs `20261212000001_open_signup_plans_waitlist.sql` to have run first. It's safe to run twice.
2. **Scheduled jobs**: open `supabase/scheduled-jobs.sql`, replace `YOUR_APP_URL` and `YOUR_CRON_SECRET`, and run it. This schedules reminders (5 min), cleanup (daily), automations (5 min) and admin digests (hourly).
3. **Domain**: Vercel → Project → Settings → Domains → Add `admin.pointandeat.com`. At your DNS provider, add the record Vercel shows (usually `CNAME admin → cname.vercel-dns.com`). Wait for the certificate.
4. **Auth redirects**: Supabase → Authentication → URL Configuration → Redirect URLs → add `https://admin.pointandeat.com/**`.
5. **Email domain**: Resend → Domains → Add `mail.pointandeat.com` → add the SPF (TXT), DKIM (TXT/CNAME) and MX records it shows. Also add a DMARC record on the root domain, e.g. `_dmarc.pointandeat.com TXT "v=DMARC1; p=none; rua=mailto:dmarc@pointandeat.com"`. Wait for "Verified".
6. **Env vars**: add the variables above and redeploy.
7. **RevenueCat**: webhook URL `https://admin.pointandeat.com/api/webhooks/revenuecat` with the authorization value, all events, production + sandbox. In the native app, call `Purchases.logIn(<Supabase user id>)` right after sign-in (and `Purchases.logOut()` on sign-out) so purchases attach to the right account. Entitlement products whose id contains `annual`/`year` count as annual and `month` as monthly.
8. **Make your dad an Owner**: Settings → Team → Invite with role Owner (an existing account gets it immediately; a new person gets it at sign-up). Or in SQL: `update public.profiles set role = 'super_admin' where email = 'dad@example.com';`.
9. **Backfill events** (once, so funnels and retention include history):
   ```bash
   node scripts/backfill-events.mjs            # dry run: shows counts
   node scripts/backfill-events.mjs --confirm  # writes (idempotent; safe to re-run)
   ```
   It reads `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` from the environment or `.env.local`.
10. **Check**: Settings → Integrations shows everything configured and a recent automations run. Review the seeded flows and templates, then Activate the ones you want.

## Local development

```bash
node scripts/local-stack/stack.mjs     # local Postgres + PostgREST + emulated auth
npm run dev:e2e                        # app on :3100 against the stack
node scripts/seed-admin-demo.mjs       # ~300 demo users, 90 days of data
```

Open `http://admin.localhost:3100` and sign in as `owner@demo.test` or `staff@demo.test` (password `demo-pass-123`, local stack only). The automation engine can be run by hand with `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3100/api/cron/automations`.

Tests: `npm test` (unit), `npm run test:db` (migrations, RLS, segment SQL), `npm run test:e2e` (includes `tests/e2e/admin.spec.ts`).

The seven starter flows are defined in `src/lib/ops/automations/seeds.ts`. After changing them, run `node scripts/gen-automation-seeds.mjs` to rewrite the seed block in the migration (a unit test fails if they drift).

## Digests, alerts and reports

- `GET /api/cron/admin-digests` runs hourly. Each Owner/Staff member gets their own digest at their chosen hour in their time zone (Settings → My notifications); the default is a monthly summary on the 1st at 8:00 and everything else off.
- Alerts (AI spend over the alert level, error spike, refund spike, webhook failures, new paying subscriber) are each sent at most once per 24 hours per person, by the same channel as the digest. Thresholds are in Settings → Sending & billing defaults.
- `/reports/YYYY-MM` is a printable monthly business report ("Print / Save as PDF"), with CSV download for owners. The monthly digest links to it.
- Digest and admin emails are logged with category `admin` and never count in customer email stats.

## Decisions to review

- Marketing email is opt-out (everyone starts subscribed, every email has one-click unsubscribe), which is the US norm under CAN-SPAM. Change the `email_preferences.marketing_opt_in` default to `false` if you'd rather ask first.
- Segments use `user_facts`, which can be up to 10 minutes old. If/else branches always use fresh data.
- Sandbox (test) purchases update a user's plan so you can test, but never count as revenue.
- The store fee defaults to 15% (small-business program) for both stores; change it in Settings if you pass $1M/year.
