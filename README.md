<p align="center"><img src="public/icons/logo-horizontal-web.png" alt="Fuel" width="280"></p>

<p align="center"><b>Snap it. Track it. Fuel your goals.</b><br>A private, AI-powered calorie & nutrition tracker for iPhone (installable web app).</p>

---

## What Fuel does

- **Snap a photo** of a meal → AI identifies foods, estimates portions and nutrition, and **logs it automatically**. Edit, **Fix Results** in plain English ("that's Diet Dr Pepper"), change the portion, or undo.
- Also log by **description**, **voice**, **nutrition label photo**, **USDA food search**, **barcode**, **manual entry**, **favorites** and **recent meals** (repeats cost nothing).
- Daily dashboard: calories, protein/carbs/fat, fiber & more, water, week calendar, streak.
- Progress: trends, weight with smoothed trend & goal projection, measurements, private progress photos, exercise, weekly AI recap, conservative target suggestions (only applied with your approval).
- **AI Coach** that answers from your real logged data.
- **Admin dashboard**: invite users, AI cost by feature/user/model, budget & safeguards, model choice, errors, storage.
- Private by design: invite-only, every user's data isolated by database Row Level Security, meal photos auto-deleted after 90 days.

**Tech:** Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · Supabase (Postgres, Auth, Storage, RLS, pg_cron) · Claude Haiku 5.5 by default (OpenAI optional) · USDA FoodData Central · Open Food Facts · Vercel.

**Estimated running cost for two people: ~$0.25–$0.50/month** (see [docs/COSTS.md](docs/COSTS.md)).

---

## Setup guide (about 30–45 minutes, no coding needed)

You'll create free accounts, copy a few keys, and click deploy. Do the steps in order.

### 0. What you need
- A computer with [Node.js 20.9+](https://nodejs.org) (LTS) — only needed to run locally/tests.
- Free accounts: **GitHub**, **Vercel**, **Supabase**; an **Anthropic** API account (pay-as-you-go; add $5 credit).
- Optional: OpenAI account (voice fallback), USDA API key (free).

### 1. Create the Supabase project (database)
1. Go to [supabase.com](https://supabase.com) → **New project**. Pick a name (e.g. `fuel`), set a database password (save it somewhere), choose the region closest to you, **Free** plan.
2. When it's ready, open **SQL Editor** → **New query**.
3. Open the file [`supabase/migrations/20261127000001_init.sql`](supabase/migrations/20261127000001_init.sql) from this project, copy **all** of it, paste into the editor, click **Run**. You should see "Success. No rows returned".
4. Open **Project Settings → API Keys** and copy:
   - **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`
   - **Publishable key** (`sb_publishable_…`) → `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - **Secret key** (`sb_secret_…`) → `SUPABASE_SECRET_KEY` (keep private!)
   *(Older projects show "anon" and "service_role" keys instead — put them in `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`.)*
5. **Authentication → URL Configuration**: set **Site URL** to your Vercel URL (you'll get it in step 4; come back then) and add `https://YOUR-APP.vercel.app/auth/callback` to **Redirect URLs**. For local testing also add `http://localhost:3000/auth/callback`.
6. **Authentication → Sign In / Providers → Email**: keep **Email** enabled. "Confirm email" can stay on (people click a link once) or be turned off for an easier family setup.

### 2. Get an AI key
- **Anthropic** (recommended): [console.anthropic.com](https://console.anthropic.com) → **Settings → API Keys → Create key** → `ANTHROPIC_API_KEY`. Under **Billing**, add credit and set a **monthly spend limit** (e.g. $5) as a provider-side safety net.
- **OpenAI** (optional, for voice transcription when the iPhone's built-in speech recognition isn't available): [platform.openai.com/api-keys](https://platform.openai.com/api-keys) → `OPENAI_API_KEY`. Set a usage limit under **Settings → Limits**.
- **USDA** (optional but recommended): [fdc.nal.usda.gov/api-key-signup](https://fdc.nal.usda.gov/api-key-signup) → `USDA_API_KEY` (free; emailed instantly).

### 3. Put the code on GitHub
In a terminal, inside the project folder:

```bash
git init
```

```bash
git add -A
```

```bash
git commit -m "Fuel"
```

```bash
gh repo create fuel --private --source=. --push
```

(The last command uses the GitHub CLI; alternatively create a **private** repo on github.com and follow its "push an existing repository" instructions.)

### 4. Deploy on Vercel
1. [vercel.com/new](https://vercel.com/new) → **Import** your `fuel` repo. Framework is detected as Next.js.
2. Before clicking Deploy, open **Environment Variables** and add (names exactly as written):

| Name | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | from step 1 |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | from step 1 |
| `SUPABASE_SECRET_KEY` | from step 1 |
| `SUPER_ADMIN_EMAIL` | **your** email (the one you'll sign up with) |
| `ANTHROPIC_API_KEY` | from step 2 |
| `CRON_SECRET` | any long random text (e.g. run `openssl rand -hex 32`) |
| `NEXT_PUBLIC_APP_URL` | your Vercel URL, e.g. `https://fuel-xyz.vercel.app` (add after first deploy, then redeploy) |
| `USDA_API_KEY` | optional |
| `OPENAI_API_KEY` | optional |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | optional — see Push notifications |

3. Click **Deploy**. When done, copy your URL, set `NEXT_PUBLIC_APP_URL`, finish Supabase step 1.5, and **Redeploy** (Deployments → ••• → Redeploy).

### 5. Turn on scheduled jobs (photo cleanup + reminders)
1. Supabase → **SQL Editor** → New query.
2. Paste [`supabase/scheduled-jobs.sql`](supabase/scheduled-jobs.sql), replace `YOUR_APP_URL` and `YOUR_CRON_SECRET` (same value as in Vercel), **Run**.
3. Vercel also runs the cleanup once a day (`vercel.json`) as a backup.

### 6. Create your admin account
1. Open your Vercel URL on your phone or computer → **Create account** using exactly the `SUPER_ADMIN_EMAIL` address.
2. Confirm your email if asked. You'll land in onboarding; afterwards **Profile → Administration** appears. You are the super-admin.

> Alternative (manual): in Supabase SQL Editor run
> `update public.profiles set role = 'super_admin' where email = 'you@example.com';`

### 7. Invite your dad (and others)
**Profile → Administration → Users → Invite someone** → enter their email → **Approve email**. Then send them the link to your app; they tap **Create account** with that email. (Toggle "Also send an invitation email" to have Supabase email them a link — Supabase's free built-in email is rate-limited to a few per hour.)

Fuel blocks sign-ups from any email you haven't approved — enforced inside the database.

### 8. Install on iPhone
1. Open your Fuel URL in **Safari**.
2. Tap the **Share** button.
3. Choose **Add to Home Screen** → **Add**.
4. Open Fuel from the Home Screen (it runs full-screen like an app).

---

## Health integrations & activity (optional)

Everything here is free and uses no AI.

1. **Apply the health migrations, in order.** Supabase → SQL Editor → paste and run [`supabase/migrations/20261128000001_health_activity.sql`](supabase/migrations/20261128000001_health_activity.sql), then [`supabase/migrations/20261129000001_activity_fixes.sql`](supabase/migrations/20261129000001_activity_fixes.sql), then [`supabase/migrations/20261129000002_workout_duplicates.sql`](supabase/migrations/20261129000002_workout_duplicates.sql) (duplicate-workout reconciliation). The second one adds workout overrides and exclusions, the per-day override and the "Manual override" mode. It is additive and safe to re-run.
2. **Garmin (direct).** Each person connects in Fuel: **Profile → Integrations & activity → Garmin → Connect**.
   - The wizard walks them through creating their own free Garmin **Personal API** key and pasting it in.
   - Fuel stores the key encrypted on the server and refreshes Garmin data every 3 hours using the existing 5-minute reminder job. Re-running `supabase/scheduled-jobs.sql` isn't needed.
3. **Apple Health.** Build the **Fuel Health Sync** shortcut once by following [docs/APPLE_HEALTH_SHORTCUT.md](docs/APPLE_HEALTH_SHORTCUT.md).
   - Then put its iCloud link in Vercel as `FUEL_APPLE_HEALTH_SHORTCUT_URL` and redeploy.
   - Everyone else installs it from the in-app wizard.
4. **Manual workouts.** These need no setup.

**How the calculations work** (all deterministic):
- **Exercise estimates.** Running uses about 1 kcal per kg per km minus resting energy. Other activities use net METs: (MET − 1) × 3.5 × kg ÷ 200 per minute.
- **Calorie adjustment.** Additional activity = max(0, active − baseline already in your goal). That amount × your eat-back % is added to the base goal, optionally capped.
  - Planned workouts count provisionally and are replaced (never added again) when completed or synced.
  - Only one activity source is used, so nothing is counted twice.
- **History.** Base goals and activity settings are both versioned by date, so past days keep the targets that applied at the time.
- **Weight trend.** A daily average of weigh-ins is smoothed with a gap-aware exponentially weighted average.
- **Health Score.** Seven weighted components (see the in-app "How is my score calculated?"). Missing data is excluded and the rest re-weighted, never counted as zero.

## Fuel Run — running plans & coaching (optional)

Fuel Run is a second experience in the same app: tap the logo in the top-left to switch. It gives you personalised, adaptive running plans, workouts, logging, progress and a running coach. Everything runs on your existing Supabase, Vercel and AI keys, with no new paid services.

1. **Run the migration.** Supabase → SQL Editor → paste and run [`supabase/migrations/20261201000001_fuel_run.sql`](supabase/migrations/20261201000001_fuel_run.sql). It's additive and safe to re-run.
2. **Optional: set models and limits.** Under **Administration → AI settings** you can pick models and turn features on or off. The "Fuel Run —" rows are the new cost categories. Default AI cost for two people is about **$0.08/month**.
3. **Optional: turn on reminders.** In Fuel Run, go to **Profile → Reminders** (needs push notifications enabled).

How it works, the training methodology, references and limitations are in [docs/FUEL_RUN.md](docs/FUEL_RUN.md).

## Push notifications (optional)
1. Run `npm run vapid` and add the three printed values to Vercel → redeploy.
2. Make sure the scheduled jobs from step 5 are set up (reminders are checked every 5 minutes).
3. On iPhone (iOS 16.4+), Fuel must be **installed to the Home Screen** first. Then **Profile → Reminders → Enable**.

Notification text never includes your nutrition numbers.

## Choosing AI models & budget
**Profile → Administration → AI settings**: monthly budget (default $2, hard limit on), warning levels, per-feature model, feature on/off, rate limits, and the price table. Defaults are the cheapest capable models. Larger models cost ~20–40× more per request.

---

## Running locally (optional)

```bash
npm install
```

```bash
cp .env.example .env.local
```

Fill in `.env.local`, then:

```bash
npm run dev
```

Open http://localhost:3000.

## Tests

| Command | What it checks |
|---|---|
| `npm run typecheck` | TypeScript strict type checking |
| `npm run lint` | ESLint |
| `npm test` | 109 unit tests (incl. exercise estimates, activity adjustments, Health Score, weight analytics, Garmin parsing, encryption): nutrition math, units, Mifflin-St Jeor, historical goals, time zones/DST, trends, AI cost math, schema validation, CSV safety, notification scheduling |
| `npm run test:db` | Applies the migrations to a throwaway PostgreSQL and runs 26 security/integrity tests (RLS isolation, no self-promotion, idempotency, version conflicts, budget safeguard, cascade delete). Needs `brew install postgresql@17`. |
| `npm run test:e2e` | 15 Playwright end-to-end workflows on a phone viewport against a local Supabase-compatible stack (real Postgres + PostgREST; emulated auth/storage) with a deterministic AI test double. Needs PostgreSQL and `brew install postgrest`, then `npx playwright install chromium`. |
| `npm run build` then `npm run check:secrets` | Production build; verifies no secret keys are in the browser bundle |

The AI test double (`FUEL_MOCK_AI=1`) is refused in production builds.

---

## Troubleshooting
- **"Fuel isn't connected to its database yet"** → Supabase variables missing in Vercel; add them and redeploy.
- **"This email hasn't been invited yet"** → approve it in Admin → Users (or check `SUPER_ADMIN_EMAIL` spelling).
- **Confirmation/reset link goes to localhost or fails** → set Supabase Site URL and Redirect URLs (setup step 1.5).
- **"AI isn't configured yet"** → add `ANTHROPIC_API_KEY` (or OpenAI) in Vercel and redeploy; check Admin → AI settings shows "Configured".
- **"The monthly AI budget has been reached"** → raise it in Admin → AI settings, or wait for next month. Non-AI logging still works.
- **Camera doesn't open** → iPhone Settings → Safari → Camera → Allow. Fuel falls back to the regular photo picker.
- **Reminders don't arrive** → app must be installed to Home Screen (iOS 16.4+), VAPID keys set, scheduled jobs created; check Admin → Errors & storage.
- **Food search says unavailable** → add a `USDA_API_KEY` (the shared demo key is heavily rate-limited).

## Privacy & data
- Food photos, descriptions, voice transcriptions and relevant nutrition summaries are sent to the configured AI provider to produce estimates. Progress photos and passwords never are. Review each provider's data-retention policy.
- Users can export CSVs, delete photos, clear coach history and delete their account (all files are removed) from Profile.
- The admin sees account info and AI usage/cost metadata — not meals, photos or conversations — through the app.

## Data sources & attribution
- USDA FoodData Central (public domain).
- Open Food Facts — © Open Food Facts contributors, Open Database License (ODbL).

## Project structure
```
src/app/(app)/        Screens (home, log/*, meal/[id], progress, coach, profile/*, admin, onboarding)
src/app/(auth)/       Sign in, sign up, password reset
src/app/api/          Server API routes (all authorization checked server-side)
src/lib/nutrition/    Deterministic nutrition engine (totals, units, targets, trends, labels)
src/lib/ai/           Provider-agnostic AI layer, prompts, schemas, pricing, budget
supabase/migrations/  Database schema, RLS policies, storage buckets, functions
tests/                unit / db / e2e tests
```
