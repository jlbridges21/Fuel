# Fuel Run — running coach & adaptive training

Fuel Run is a second experience inside the Fuel app. It shares Fuel's account, database, AI accounting and activity records. It plans running training and adapts it; nutrition stays in Fuel.

- **Fuel** (blue): nutrition, calories, macros, water, weight, activity-adjusted goals.
- **Fuel Run** (orange): plans, workouts, logging, adaptation, progress, races, running coach.

Tap the logo in the top-left of either experience to switch. There is one PWA install, one login and one database.

---

## 1. Architecture

| Layer | Where | Notes |
|---|---|---|
| Training engine (pure, deterministic) | `src/lib/run/*.ts` | No AI and no database access. Fully unit-tested. |
| Server data layer | `src/lib/run/server.ts`, `results.ts`, `races-server.ts`, `coach.ts`, `context.ts`, `predict-server.ts`, `notify.ts` | Uses the signed-in user's Supabase client, so RLS applies. |
| API routes | `src/app/api/run/**` | Validated with zod; errors are sanitized. |
| UI | `src/app/(app)/run/**`, `src/components/run/**` | Mobile-first, light and dark. |
| Database | `supabase/migrations/20261201000001_fuel_run.sql` | Additive only. Every user table has RLS. |

### Engine modules (`src/lib/run`)

- **Units and paces:** `units.ts` converts pace, speed, duration and distance. Treadmill speed is `mph = 60 ÷ min-per-mile`.
- **Performance model:** `performance.ts` computes the performance index, pace zones, race predictions and target options.
- **Intensity:** `intensity.ts` builds heart-rate zones (%max, HRR/Karvonen, %LTHR, custom) and the RPE scale.
- **Runner assessment:** `catalog.ts` holds the event profiles, goal types and runner assessment.
- **Workout model:** `workout-model.ts` defines structured workouts (steps and nested repeats). It is the single source of truth for totals.
- **Workout builders:** `workouts.ts` builds easy, recovery, long variants, tempo, threshold, intervals, hills, fartlek, strides, progression, race pace, run/walk, time trial, shakeout and race.
- **Plan generator:** `plan.ts` handles feasibility, periodization, volume progression, scheduling, secondary races, strength and mobility placement.
- **Validation:** `validate.ts` checks every plan and every change before it is saved.
- **Adaptive engine:** `adapt.ts` holds the rules, the minor/major/safety classification, the vacation, illness, pause and resume transforms, and undo.
- **Analytics:** `analytics.ts` covers activity matching, training load, weekly series, adherence, weighted pace, pace trends, personal records and interval analysis.
- **Race prep:** `race.ts` builds pacing split tables, fueling guidance, checklist defaults and the race-day timeline.
- **Strength and mobility:** `strength.ts` holds the original exercise library, session builder, load suggestions and mobility routines.
- **Content and export:** `content.ts` holds the coaching text. `export.ts` builds the CSV (formula-injection safe) and ICS files.

## 2. App switching

- **Switcher:** `AppSwitcher` (`src/components/run/app-switcher.tsx`) is the tappable logo + name + chevron. It opens a bottom sheet with both experiences.
- **Theme:** the accent follows the route through `html[data-exp="run"]`. The inline script in `src/app/layout.tsx` sets it before first paint to avoid a flash. The CSS tokens in `globals.css` swap `--primary*` to orange. Neutral, card and dark tokens are shared.
- **Navigation:** `AppShell` shows Fuel's nav (with the + button) or Fuel Run's five tabs: Today, Plan, Progress, Coach, Profile. Fuel Run has no centre + button.
- **Remembered state:** the last experience and the last path in each are saved in `localStorage`. The experience is also saved on the account (`profiles.preferences.lastExperience`). Opening the app at `/` restores the last experience.
- **First visit:** Fuel Run's Today redirects to onboarding until onboarding is complete. Nutrition-only users are never forced into it.

## 3. Database (migration `20261201000001_fuel_run.sql`)

**Tables:**
- `runner_profiles` holds onboarding draft and answers, the assessment, preferences, availability, HR settings, private health notes, strength settings and the fitness estimate.
- `runner_benchmarks` and `runner_fitness_estimates` keep fitness history.
- `races` stores A/B/C races, results, pacing and fueling notes.
- `training_plans`, `training_plan_versions` and `training_weeks` hold the plan. A partial unique index allows only one active or paused plan per user.
- `scheduled_workouts` holds structured prescriptions. `original` keeps the first prescription forever, and `revision` is used for optimistic locking.
- `workout_results`, `workout_splits`, `workout_feedback` and `strength_logs` store actual performance. They are separate from the prescription.
- `training_adjustments` stores before/after snapshots, classification, rule and algorithm version, AI involvement and undo state. `training_pauses` stores pauses.
- `personal_records`, `weekly_training_reviews` and `race_checklist_items` cover records, reviews and checklists.

**Changes to existing tables:**
- `coach_conversations.context` is `fuel` or `run`.
- New `ai_usage_logs.feature` values: `run_coach`, `run_plan`, `run_adjust`, `run_screenshot`, `run_weekly`, `run_race`.
- New notification kinds: `run_workout`, `run_long`, `run_strength`, `run_weekly`, `run_race`, `run_adjustment`, `run_checkin`.

**Atomic RPCs** (`security invoker`, so RLS applies):
- `fr_create_plan` archives the current plan, cancels its future unfinished workouts and their planned nutrition entries, then inserts the plan, weeks and workouts and version 1. It all happens in one transaction.
- `fr_apply_changes` applies a change set with revision checks. Completed and partial workouts can never be modified. It bumps the plan version, records the version and adjustment, and recomputes weekly totals.

Exercise and mobility libraries live in versioned code (`strength.ts`), not in a table. That keeps content tested and reviewable.

## 4. Shared activity and duplicate prevention

Fuel's `exercise_entries` table is the canonical activity record. Fuel Run does not create a second exercise system.

1. **Provisional entries.** For the next 7 days, every scheduled run or strength session has one linked `exercise_entries` row with `status='planned'` (`scheduled_workouts.exercise_entry_id`). Fuel's adjustment engine already treats planned workouts as provisional. It respects the user's mode, `planned_adjust`, eat-back %, baseline, cap and macro settings, and it does nothing when adjustments are off. You can turn this link off in settings.
2. **Logging a run.** Logging a run in Fuel Run completes that same row with actual distance, time and calories (estimated if not entered). If a watch already synced the session, the result links to the imported row instead.
3. **Garmin, Apple Health or Strava syncs.** Fuel's existing reconciliation (`reconcileDates`) links the planned row to the import, so it is counted once. Fuel Run then matches imports to workouts with `matchConfidence`: same day, running, and distance or duration within 30% counts as high. High matches are linked automatically and the user is asked for feedback. Uncertain ones are shown for confirmation: "Yes, link it", "Extra run" or "Ignore".
4. **Uniqueness.** `workout_results` has unique indexes on `workout_id`, `activity_id` and `(user_id, client_request_id)`. Screenshot, manual and synced data for one session cannot become separate workouts.
5. **Strava data.** Strava-derived results inherit the source's `retain_until` (Strava API policy) and are purged by cleanup. They are also never sent to an AI provider.

## 5. Onboarding & runner assessment

**The questions.** About 20 steps, each with a progress bar, back button and server-saved draft so the user can resume:
- goal and race details
- experience and recent consistency
- longest run and easy pace
- benchmarks
- an assessment preview, then target choice
- days and time available, with long-run day
- environment and preferred intensity method
- heart rate (optional)
- injuries (optional, skippable)
- strength and mobility
- other races and time away
- preferences, then a plan preview

Existing Fuel data pre-fills the recent-running step: running entries from the last 6 weeks, each session once. Profile data (age, weight) is reused rather than asked again.

**The assessment** (`assessRunner`) produces one of six descriptive categories. It combines experience, volume, frequency, long-run history and, optionally, performance. Pace alone never decides it:
- Low current volume caps the category.
- Time off, current pain or a recent injury lowers it.
- The user can correct it.

## 6. Training methodology (independently implemented)

**Principles used** — public, well-established concepts:
- **Mostly easy running with limited intensity.** The intensity-distribution literature (e.g. Seiler & Kjerland 2006; Stöggl & Sperlich 2014) informs this. Fuel Run does not enforce one rigid ratio.
- **Progressive overload with recovery weeks.** The "10% rule" is not treated as proven: Buist et al. 2008 found a graded programme didn't reduce injuries vs. standard. Fuel Run uses conservative, ability-dependent limits instead:
  - 8–12% per week (adjusted by preset), within 1.5–8 km absolute limits;
  - cut-back weeks at about 78% every 3rd week (new, developing, returning, 50+) or every 4th week;
  - a cap on how far a week may jump beyond recently planned volume;
  - more conservative progression for beginners and returning runners.
- **Specificity and periodization.** Phases are base → build → race-specific → peak → taper. Phase lengths depend on ability, distance and time available, and long runways extend the base phase.
- **Tapering.** Bosquet et al. 2007 (meta-analysis) informs a 1–3 week volume reduction by event while keeping some intensity.

**Implementation choices** — these are Fuel Run's own:
- **Event profiles** (`catalog.ts`): peak weekly volume by ability, long-run ranges and time caps, minimum and ideal weeks, starting base requirements and taper length. They are conservative planning targets, not taken from any proprietary plan.
- **Feasibility:** a plan is blocked when weeks are short of the minimum for the ability, the base is too low for long events, or the ultra prerequisites aren't met. The user gets alternatives (later date, shorter distance, base first). A completion-only plan is offered only when weeks are at least 75% of the minimum and the base is adequate. Progression is never accelerated to fit a deadline.
- **Frequency:** runs per week are at most `min(available days, cap by ability, recent + 1)`.
- **Quality sessions:** 0–2, occasionally 3 for intermediate+ with ≥ 5 runs. Hard days are never adjacent to each other or to the long run, including across weeks. A workout-type long run (race-pace or fast finish) replaces one quality session that week.
- **Long run:** grows at most 2–3 km a week. It is capped by the event range, by a share of weekly volume and by the user's time on that day.
- **Beginners and return to running:** progressive run/walk stages (original table). Returning runners start at a stage set by time off and injury, then rebuild continuous running gradually.
- **Secondary races:** a race replaces that day's run. Hard sessions are eased 1–2 days before and for a recovery window after (`recoveryDays`: about 1 day per 3 km raced for an all-out effort, fewer for controlled efforts). An all-out race near a long run replaces the long run. A B race within 14 days of the A race becomes a controlled effort.
- **Strength:** placed on rest or easy days and never the day before a key run. Sessions before a key day use light lower-body work; taper and recovery weeks use reduced maintenance volume. Exclusions are respected.
- **Validation** (`validate.ts`) covers:
  - dates, structure and positive values;
  - segment totals = planned distance, and weekly totals = sum of workouts;
  - no two runs on a day, no consecutive hard days (except deliberate ultra back-to-backs), nothing hard in the 3 days before a race;
  - the race on its date and nothing after it;
  - no intervals for new runners, limitation compliance, progression and long-run share.

  Invalid plans are rejected and never saved.

## 7. Paces, heart rate, effort

- **Performance index.** It uses the published oxygen-cost and sustainable-fraction equations (Daniels & Gilbert, 1979):
  - `VO2(v) = −4.60 + 0.182258v + 0.000104v²`
  - `F(t) = 0.8 + 0.1894393e^(−0.012778t) + 0.2989558e^(−0.1932605t)`

  Equivalent times are solved numerically. Training zones are Fuel Run's own intensity bands, expressed as fractions of the index (`BANDS` in `performance.ts`); no pace tables are copied. Race-pace zones are equivalent race paces ± 1.5–2%.
- **Benchmarks.** Only races, time trials and "hard" efforts count; "hard" efforts are discounted 1.5%. Old results decay about 1% a month after 8 weeks (8% max), and interrupted training discounts further.
- **Without a benchmark.** Paces come from the stated easy pace, or a conservative default by ability, and are labelled as estimates with wider ranges. Effort leads in that case.
- **Pace bias.** Conservative is +2.5%, challenging is −1.5%. The goal pace is used for race-pace work only within a realistic band of current fitness (94–115%). Otherwise the current race-equivalent pace is used, with an explanation.
- **Heart rate.** The method is always labelled, and an estimated maximum (Tanaka et al. 2001: 208 − 0.7 × age) is flagged as an estimate. Zones are never inferred from average HR alone.
- **Perceived effort.** 1–10 with plain descriptions per zone.

## 8. Race predictions

- **Method.** Equivalent time from the performance index (a Riegel-like curve that falls out of the equations).
- **Endurance allowance.** For distances over 10 km, Fuel Run adds an allowance when weekly volume or long runs fall short of what the distance needs.
- **Ranges.** Predictions are asymmetric ranges that widen with extrapolation ratio, data age and confidence.
- **No prediction** for marathons without endurance background, and none above 50 km.
- **Presentation.** Always shown as estimates with confidence and their basis. Target options are conservative, recommended and ambitious, based on realistic expected gains by ability and weeks, and rounded to tidy times.

## 9. Training load

- **Weekly load.** 7-day vs. 28-day average running distance.
- **Session RPE load.** Minutes × RPE (Foster et al. 2001), calculated only when RPE was reported, with coverage shown. RPE values are never invented.
- **Limits.** The acute:chronic comparison is shown as a trend indicator only. It is not an injury predictor; Impellizzeri et al. 2020 critique the ACWR, and Fuel Run never uses it alone to change a plan.

## 10. Adaptive rules (`adapt.ts`, version `adapt-1`)

The engine is evaluated after logging or feedback, after imports (on Today load), and on "missed" check-ins. It is deterministic; no AI is involved.

| Rule | Trigger | Change | Class |
|---|---|---|---|
| `pain_stopped` / `pain_affecting` | Pain stopped or affected a run (≤ 3 days ago) | Suspend demanding sessions for 7 or 3 days, with care guidance | **safety** (immediate) |
| `single_fatigue` | Last run "very fatigued" or "much harder" | Next hard session within 2 days → easy, or −20% | minor |
| `repeated_fatigue` | ≥ 3 of the last 5 runs (14 days) harder than expected or unusually tired | Next 7 days at 80%, one quality session → easy | major |
| `easier_trend` | ≥ 4 of the last 4–6 quality sessions easier than expected, completed as planned, no pain, RPE ≤ 7 | +0.8 index (≈1.5% faster paces) | major |
| `benchmark_pace` | New race or time trial result | Re-estimate fitness: < 1 point is a minor auto update, otherwise major | minor/major |
| `missed` | Scheduled date passed with no result | Mark missed. A key session missed ≤ 2 days ago moves only to a later day this week that passes validation (it may replace an easy run). Otherwise it is skipped. Missed volume is never crammed in. | minor |
| `unplanned_load` | Demanding unplanned activity (RPE ≥ 7 or ≥ 75 min) the day before a hard session | Move that session +1 day if valid, otherwise −20%. Neutral wording. | minor |
| `gap_return` | ≥ 7 days without running and ≥ 2 missed | Next 7 days at 60–75%, all easy | major |

**Applying rules:**
- One fast run never changes paces.
- Minor changes apply automatically only if the user allows it (default on); otherwise they become suggestions. Missed-workout bookkeeping is always applied.
- Major changes are stored as proposals and show Approve / Keep current plan. Approval re-bases on current revisions and skips workouts completed in the meantime.
- Each trigger runs once (`dedupe_key`).

**"Something changed" options** (each previews first, then applies as a recorded major change):
- **Vacation:** none, easy, easy + long, reduced or full, with a max-minutes cap. After ≥ 7 days off, the first sessions back are eased.
- **Not feeling 100%** (illness, fatigue, aches): reduced, easy + long, short easy, or no running, followed by a slow, balanced or quick return.
- **Injury or break:** pauses the plan. Sessions are suspended, not deleted. Resuming eases the first 3, 7 or 14 days depending on time away. Fuel Run never assumes medical clearance after a fixed number of days.

**Versioning and undo:**
- Every change runs through `fr_apply_changes`, which records before/after snapshots, a plan version, the rule and the algorithm version.
- Undo reverses only workouts still at the revision the adjustment produced. Completed history is never touched.
- A full rebuild archives the previous plan (its history stays). "Undo rebuild" (`restore_previous`, within 48 h) reactivates it.

## 11. Strength & mobility

- **Exercise library.** Original, 29 exercises: target muscles, equipment, difficulty, steps, common mistakes, alternatives and exclusion tags.
- **Sessions** are built from location, equipment, minutes, level, exclusions and the day context (full, light lower-body or maintenance).
- **Logging.** Sets, reps, weight, skip and session RPE are logged. Load suggestions increase only when the last session was completed at RPE ≤ 7, and never when fatigued or close to a race.
- **Mobility.** Four routines: dynamic warm-up, post-run, lower-body and recovery flow. They are clearly not rehabilitation.

## 12. Nutrition integration

- **Planned and completed runs.** See §4. Fuel's existing engine does all calorie math and respects the user's base goal, eat-back %, baseline, cap and macro settings. Fuel Run never changes base goals.
- **Today screen.** Fuel Run's Today shows today's nutrition summary, which links to Fuel. Fuel's dashboard shows today's planned run, which links to Fuel Run.
- **Fueling guidance.** Long-run and race fueling guidance is deterministic and general: under 60 min no carbohydrate is needed; 60–150 min, 30–60 g/h; over 150 min, 60–90 g/h if the gut is trained. Drink to thirst, don't overdrink, and include sodium in heat. Suggestions are never logged as food.
- **Coaches.** Each coach gets narrow context from the other experience. The Fuel coach sees the next 3 days of training only when the question mentions running or training. The running coach sees today's nutrition only when the question mentions food or fueling.

## 13. AI usage & cost

AI is optional; core training works with AI disabled or over budget. Everything numerical is deterministic.

| Feature (cost category) | When | Default model | Max output |
|---|---|---|---|
| Running Coach Chat (`run_coach`) | User message. Structured reply plus an optional action proposal, validated server-side; the user confirms through normal endpoints. | Claude Haiku 5.5 | 900 |
| Training Plan Personalization (`run_plan`) | "Explain my plan" button, cached on the plan | Haiku | 700 |
| Training Plan Adjustment (`run_adjust`) | "Something else" free text → suggested workflow | Haiku | 500 |
| Workout Screenshot Analysis (`run_screenshot`) | Screenshot upload; images processed in memory, never stored | Haiku (vision) | 1500 |
| Weekly Training Review (`run_weekly`) | On request, at most once per completed week, cached | Haiku | 500 |
| Race Preparation Guidance (`run_race`) | Race briefing button, cached on the race | Haiku | 700 |

**Safeguards.** Fuel Run uses the existing budget reservation, hard limit, essential-only threshold and per-minute/hour throttling. It also has its own daily cap per user (`runAiPerDay`, default 30) and a screenshot limit (`maxScreenshots`, default 3). Both are editable in Administration → AI settings, along with each feature's model and on/off switch. Administration → Fuel Run shows the counts and the Fuel vs. Fuel Run cost split.

**Estimated incremental cost for 2 regular users** (Haiku at $0.10/M input and $0.50/M output, as in the pricing table):
- **Coach:** about 4.5k input + 300 output tokens ≈ $0.0006 per message. 2 users × 40 messages a month ≈ **$0.05**.
- **Screenshots:** about 5k input + 400 output ≈ $0.0007 each. 2 × 12 ≈ **$0.02**.
- **Weekly reviews:** 2 × 4 ≈ **$0.002**.
- **Plan explanations, race briefings, adjustment parsing:** ≈ **$0.005**.
- **Total ≈ $0.08 / month**; about $0.20 with heavy use. Switching features to Sonnet multiplies this roughly 20×.

## 14. Notifications

There are seven optional Fuel Run reminders, set in Profile → Reminders. They use the existing Web Push and the 5-minute job, and are sent only when relevant: a workout is actually scheduled, a long run is tomorrow, a review exists, it's race week, a proposal is waiting, or a pause or vacation return date has arrived. The text is lock-screen safe and never guilt-tripping. On iPhone, Web Push requires the app to be installed to the Home Screen (iOS 16.4+), and delivery isn't guaranteed by the OS.

## 15. Exports

- **CSV:** the plan with actual results and feedback, in the user's units. Formula injection is neutralised.
- **ICS (download):** all-day events, so they don't drift between time zones. A downloaded file is **static** and won't update.
- **Calendar subscription:** a private token URL. Only its SHA-256 hash is stored, and it can be revoked. It reflects plan changes whenever the calendar app refreshes, which is typically every few hours.
- **PDF:** `/run/plan/print` is a print-optimised page; use the browser's Print → Save as PDF.

## 16. Security & privacy

- **Access control.** RLS covers all user tables, and the RPCs run as the caller. Cross-user isolation is tested in `tests/db/10_security_tests.sql` and `tests/e2e/run.spec.ts`.
- **What admins can see.** Admin metrics are counts and costs only. Injury notes, feedback text and coach conversations are never exposed.
- **AI inputs.** AI never writes data. Screenshots, notes and imported data are treated as untrusted in prompts, and all structured outputs are validated with zod and server-side normalisation (units, durations and cross-checks).
- **Deletion.** Account deletion cascades to all Fuel Run tables. Users can also delete results, clear the running coach, archive or delete plans, remove their running profile, and turn off AI coaching.

## 17. Testing

```bash
npm run typecheck
```

```bash
npm run lint
```

```bash
npm test
```

```bash
npm run test:db
```

```bash
npx playwright test
```

**What each suite covers:**
- **Unit tests:** `tests/unit/run-plan.test.ts` (generation across distances, frequencies, goals and limitations; feasibility; validation; secondary races; strength) and `tests/unit/run-engine.test.ts` (units, performance model, HR, totals, adaptation rules, matching, analytics, records, pacing, fueling, exports, nutrition de-duplication).
- **Database tests:** atomic and versioned RPCs, revision conflicts, immutable history, one active plan, idempotent results, RLS isolation.
- **End-to-end:** `tests/e2e/run.spec.ts` covers switching, onboarding, infeasible goals, logging and de-duplication, adaptation and undo, the pain safety rule, screenshot extraction (mock AI), secondary races, exports and isolation.

## 18. Limitations & assumptions

- **Not scientifically validated.** The methodology combines established principles with Fuel Run's own conservative rules. It hasn't been validated in a trial, and plans and predictions are guidance, not guarantees.
- **Ultras.** Ultra plans go up to 100 miles but are gated by experience and volume. Ultra finish times aren't predicted.
- **Elevation and terrain.** These only add notes and effort-based pacing; there's no course modelling.
- **Hills.** Hill and treadmill incline guidance is effort-based; Fuel Run has no grade-adjusted pace.
- **Imported activities.** Matching to imports happens when Fuel Run's Today screen is loaded (or a run is logged), not instantly when a watch syncs.
- **Personal records.** Records from splits require uniform 1 km or 1 mile splits, and treadmill runs are excluded.
- **Not built (by design):** GPS tracking, live audio, watch apps and new wearable integrations.
