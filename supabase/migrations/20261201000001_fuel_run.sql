-- =============================================================================
-- Fuel Run — adaptive running coach (additive, non-destructive).
-- Shares the Fuel account, profiles, activity records (exercise_entries) and
-- AI accounting. Every user-owned table is protected by Row Level Security.
-- Safe to run more than once.
-- =============================================================================

-- ---------------------------------------------------------------- runner profile
create table if not exists public.runner_profiles (
  user_id              uuid primary key references public.profiles (id) on delete cascade,
  onboarding_status    text not null default 'not_started' check (onboarding_status in ('not_started', 'in_progress', 'completed')),
  -- Draft answers + current step while onboarding (validated by the app)
  onboarding           jsonb not null default '{}'::jsonb,
  experience           text check (experience in ('never', 'recent', 'months', 'years', 'experienced', 'competitive')),
  ability              text check (ability in ('new', 'developing', 'recreational', 'intermediate', 'advanced', 'competitive')),
  assessment           jsonb not null default '{}'::jsonb,
  assessment_version   text,
  -- Recent training snapshot used for planning
  baseline             jsonb not null default '{}'::jsonb,
  availability         jsonb not null default '{}'::jsonb,
  preferences          jsonb not null default '{}'::jsonb,
  heart_rate           jsonb not null default '{}'::jsonb,
  -- Injury / limitation notes. Private: never shown in admin views.
  health_notes         jsonb not null default '{}'::jsonb,
  strength             jsonb not null default '{}'::jsonb,
  -- Current fitness estimate (performance index, basis, confidence)
  fitness              jsonb not null default '{}'::jsonb,
  ai_coaching          boolean not null default true,
  calendar_token_hash  text unique,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
alter table public.runner_profiles enable row level security;
drop trigger if exists runner_profiles_updated_at on public.runner_profiles;
create trigger runner_profiles_updated_at before update on public.runner_profiles
  for each row execute function public.set_updated_at();
drop policy if exists "runner profile: own" on public.runner_profiles;
create policy "runner profile: own" on public.runner_profiles
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- benchmarks & fitness history
create table if not exists public.runner_benchmarks (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  distance_km   numeric(8, 3) not null check (distance_km > 0 and distance_km <= 400),
  duration_s    numeric(9, 1) not null check (duration_s > 0 and duration_s <= 400000),
  performed_on  date not null,
  effort        text not null check (effort in ('race', 'time_trial', 'hard', 'training')),
  label         text check (label is null or char_length(label) <= 80),
  source        text not null default 'manual' check (source in ('manual', 'onboarding', 'workout', 'race')),
  result_id     uuid,
  notes         text check (notes is null or char_length(notes) <= 500),
  created_at    timestamptz not null default now()
);
create index if not exists runner_benchmarks_user on public.runner_benchmarks (user_id, performed_on desc);
alter table public.runner_benchmarks enable row level security;
drop policy if exists "benchmarks: own" on public.runner_benchmarks;
create policy "benchmarks: own" on public.runner_benchmarks
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table if not exists public.runner_fitness_estimates (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  index_value   numeric(5, 2) check (index_value is null or (index_value > 10 and index_value < 90)),
  confidence    text not null check (confidence in ('high', 'moderate', 'low', 'none')),
  basis         jsonb not null default '{}'::jsonb,
  reason        text not null check (char_length(reason) <= 200),
  method_version text not null,
  created_at    timestamptz not null default now()
);
create index if not exists runner_fitness_user on public.runner_fitness_estimates (user_id, created_at desc);
alter table public.runner_fitness_estimates enable row level security;
drop policy if exists "fitness: own" on public.runner_fitness_estimates;
create policy "fitness: own" on public.runner_fitness_estimates
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- races
create table if not exists public.races (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles (id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 100),
  race_date      date not null,
  distance_km    numeric(8, 3) not null check (distance_km > 0 and distance_km <= 400),
  distance_key   text,
  priority       text not null default 'A' check (priority in ('A', 'B', 'C')),
  -- How a secondary race is run: all out, controlled effort, or as a training run
  race_effort    text not null default 'race' check (race_effort in ('race', 'controlled', 'training')),
  target_time_s  numeric(9, 1) check (target_time_s is null or (target_time_s > 0 and target_time_s <= 400000)),
  terrain        text check (terrain in ('road', 'trail', 'track', 'mixed', 'treadmill')),
  elevation_gain_m numeric(7, 1) check (elevation_gain_m is null or (elevation_gain_m >= 0 and elevation_gain_m <= 20000)),
  location       text check (location is null or char_length(location) <= 120),
  notes          text check (notes is null or char_length(notes) <= 1000),
  status         text not null default 'upcoming' check (status in ('upcoming', 'completed', 'dns', 'dnf', 'cancelled')),
  result_time_s  numeric(9, 1) check (result_time_s is null or (result_time_s > 0 and result_time_s <= 400000)),
  result_id      uuid,
  feedback       jsonb not null default '{}'::jsonb,
  pacing         jsonb not null default '{}'::jsonb,
  fueling        jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists races_user_date on public.races (user_id, race_date);
alter table public.races enable row level security;
drop trigger if exists races_updated_at on public.races;
create trigger races_updated_at before update on public.races for each row execute function public.set_updated_at();
drop policy if exists "races: own" on public.races;
create policy "races: own" on public.races
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- training plans
create table if not exists public.training_plans (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.profiles (id) on delete cascade,
  goal_type          text not null,
  title              text not null check (char_length(title) between 1 and 120),
  race_id            uuid references public.races (id) on delete set null,
  start_date         date not null,
  end_date           date not null,
  status             text not null default 'active' check (status in ('active', 'paused', 'completed', 'archived')),
  methodology_version text not null,
  current_version    integer not null default 1 check (current_version >= 1),
  inputs             jsonb not null default '{}'::jsonb,
  summary            jsonb not null default '{}'::jsonb,
  explanation        text,
  explanation_ai     boolean not null default false,
  paused_at          timestamptz,
  archived_at        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists training_plans_user on public.training_plans (user_id, created_at desc);
-- One active (or paused) primary plan per user.
create unique index if not exists training_plans_one_current on public.training_plans (user_id) where status in ('active', 'paused');
alter table public.training_plans enable row level security;
drop trigger if exists training_plans_updated_at on public.training_plans;
create trigger training_plans_updated_at before update on public.training_plans for each row execute function public.set_updated_at();
drop policy if exists "plans: own" on public.training_plans;
create policy "plans: own" on public.training_plans
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

alter table public.races add column if not exists plan_id uuid references public.training_plans (id) on delete set null;

create table if not exists public.training_plan_versions (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.profiles (id) on delete cascade,
  plan_id           uuid not null references public.training_plans (id) on delete cascade,
  version           integer not null check (version >= 1),
  reason            text not null check (char_length(reason) <= 300),
  adjustment_id     uuid,
  algorithm_version text not null,
  created_at        timestamptz not null default now(),
  unique (plan_id, version)
);
alter table public.training_plan_versions enable row level security;
drop policy if exists "plan versions: own" on public.training_plan_versions;
create policy "plan versions: own" on public.training_plan_versions
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table if not exists public.training_weeks (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  plan_id       uuid not null references public.training_plans (id) on delete cascade,
  week_number   smallint not null check (week_number between 1 and 104),
  start_date    date not null,
  phase         text not null check (phase in ('base', 'build', 'specific', 'peak', 'taper', 'race', 'recovery', 'maintain')),
  planned_km    numeric(7, 2) not null default 0 check (planned_km >= 0 and planned_km <= 1000),
  target_km     numeric(7, 2) check (target_km is null or (target_km >= 0 and target_km <= 1000)),
  is_cutback    boolean not null default false,
  focus         text check (focus is null or char_length(focus) <= 200),
  unique (plan_id, week_number)
);
create index if not exists training_weeks_plan on public.training_weeks (plan_id, start_date);
alter table public.training_weeks enable row level security;
drop policy if exists "weeks: own" on public.training_weeks;
create policy "weeks: own" on public.training_weeks
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- scheduled workouts (structured prescriptions)
create table if not exists public.scheduled_workouts (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references public.profiles (id) on delete cascade,
  plan_id              uuid not null references public.training_plans (id) on delete cascade,
  week_id              uuid references public.training_weeks (id) on delete set null,
  plan_version         integer not null default 1,
  scheduled_date       date not null,
  kind                 text not null check (kind in ('run', 'strength', 'mobility', 'cross', 'race')),
  type                 text not null check (char_length(type) between 1 and 40),
  title                text not null check (char_length(title) between 1 and 120),
  phase                text,
  planned_distance_km  numeric(7, 2) check (planned_distance_km is null or (planned_distance_km >= 0 and planned_distance_km <= 400)),
  -- Part of planned_distance_km that is estimated from duration-only steps
  distance_estimated_km numeric(7, 2) not null default 0 check (distance_estimated_km >= 0),
  planned_duration_min numeric(6, 1) check (planned_duration_min is null or (planned_duration_min >= 0 and planned_duration_min <= 2000)),
  difficulty           smallint check (difficulty is null or difficulty between 1 and 5),
  is_key               boolean not null default false,
  purpose              text check (purpose is null or char_length(purpose) <= 500),
  -- Structured segments (warm-up / repeats / cooldown) and resolved pace targets
  structure            jsonb not null default '[]'::jsonb check (jsonb_typeof(structure) = 'array'),
  targets              jsonb not null default '{}'::jsonb,
  -- Strength / mobility session content
  session              jsonb,
  race_id              uuid references public.races (id) on delete set null,
  status               text not null default 'scheduled' check (status in ('scheduled', 'completed', 'partial', 'skipped', 'missed', 'cancelled')),
  suspended            boolean not null default false,
  moved_from           date,
  -- Planned nutrition link (an exercise_entries row with status planned)
  exercise_entry_id    uuid references public.exercise_entries (id) on delete set null,
  -- Prescription as first generated (never rewritten)
  original             jsonb,
  revision             integer not null default 1,
  notes                text check (notes is null or char_length(notes) <= 500),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index if not exists scheduled_workouts_user_date on public.scheduled_workouts (user_id, scheduled_date);
create index if not exists scheduled_workouts_plan_date on public.scheduled_workouts (plan_id, scheduled_date);
alter table public.scheduled_workouts enable row level security;
drop trigger if exists scheduled_workouts_updated_at on public.scheduled_workouts;
create trigger scheduled_workouts_updated_at before update on public.scheduled_workouts for each row execute function public.set_updated_at();
drop policy if exists "workouts: own" on public.scheduled_workouts;
create policy "workouts: own" on public.scheduled_workouts
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- results (actual performance; never overwrite the prescription)
create table if not exists public.workout_results (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.profiles (id) on delete cascade,
  client_request_id  uuid,
  workout_id         uuid references public.scheduled_workouts (id) on delete set null,
  -- Canonical activity record shared with Fuel nutrition (exercise_entries)
  activity_id        uuid references public.exercise_entries (id) on delete set null,
  local_date         date not null,
  started_at         timestamptz,
  activity_type      text not null default 'running' check (activity_type in ('running', 'walking', 'hiking', 'cycling', 'strength', 'swimming', 'elliptical', 'rowing', 'hiit', 'mobility', 'other')),
  completion         text not null default 'as_planned' check (completion in ('as_planned', 'modified', 'partial', 'unplanned', 'race')),
  distance_km        numeric(8, 3) check (distance_km is null or (distance_km >= 0 and distance_km <= 400)),
  moving_s           numeric(9, 1) check (moving_s is null or (moving_s > 0 and moving_s <= 400000)),
  elapsed_s          numeric(9, 1) check (elapsed_s is null or (elapsed_s > 0 and elapsed_s <= 400000)),
  avg_pace_s_per_km  numeric(7, 2) check (avg_pace_s_per_km is null or (avg_pace_s_per_km > 100 and avg_pace_s_per_km < 3000)),
  avg_hr             smallint check (avg_hr is null or avg_hr between 30 and 240),
  max_hr             smallint check (max_hr is null or max_hr between 30 and 240),
  elevation_gain_m   numeric(7, 1) check (elevation_gain_m is null or (elevation_gain_m >= 0 and elevation_gain_m <= 20000)),
  calories           numeric(7, 1) check (calories is null or (calories >= 0 and calories <= 15000)),
  source             text not null default 'manual' check (source in ('manual', 'screenshot', 'garmin', 'apple_health', 'strava', 'quick')),
  -- Which fields were measured, entered, calculated or extracted
  provenance         jsonb not null default '{}'::jsonb,
  notes              text check (notes is null or char_length(notes) <= 1000),
  -- Strava API policy: Strava-derived results are purged after this time
  retain_until       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create unique index if not exists workout_results_request on public.workout_results (user_id, client_request_id) where client_request_id is not null;
create unique index if not exists workout_results_one_per_workout on public.workout_results (workout_id) where workout_id is not null;
create unique index if not exists workout_results_one_per_activity on public.workout_results (activity_id) where activity_id is not null;
create index if not exists workout_results_user_date on public.workout_results (user_id, local_date desc);
create index if not exists workout_results_retain on public.workout_results (retain_until) where retain_until is not null;
alter table public.workout_results enable row level security;
drop trigger if exists workout_results_updated_at on public.workout_results;
create trigger workout_results_updated_at before update on public.workout_results for each row execute function public.set_updated_at();
drop policy if exists "results: own" on public.workout_results;
create policy "results: own" on public.workout_results
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table if not exists public.workout_splits (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  result_id       uuid not null references public.workout_results (id) on delete cascade,
  position        smallint not null check (position between 0 and 500),
  kind            text not null default 'rep' check (kind in ('rep', 'split', 'lap')),
  distance_m      numeric(8, 1) check (distance_m is null or (distance_m > 0 and distance_m <= 100000)),
  duration_s      numeric(8, 1) check (duration_s is null or (duration_s > 0 and duration_s <= 86400)),
  avg_hr          smallint check (avg_hr is null or avg_hr between 30 and 240),
  recovery_s      numeric(7, 1) check (recovery_s is null or (recovery_s >= 0 and recovery_s <= 7200)),
  recovery_m      numeric(7, 1) check (recovery_m is null or (recovery_m >= 0 and recovery_m <= 10000)),
  completed       boolean not null default true,
  source          text not null default 'manual' check (source in ('manual', 'screenshot', 'import')),
  notes           text check (notes is null or char_length(notes) <= 200),
  unique (result_id, kind, position)
);
alter table public.workout_splits enable row level security;
drop policy if exists "splits: own" on public.workout_splits;
create policy "splits: own" on public.workout_splits
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.workout_results r where r.id = result_id and r.user_id = (select auth.uid())));

create table if not exists public.workout_feedback (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  result_id     uuid not null unique references public.workout_results (id) on delete cascade,
  rpe           smallint check (rpe is null or rpe between 1 and 10),
  difficulty    smallint check (difficulty is null or difficulty between -2 and 2),
  energy        text check (energy in ('low', 'normal', 'high')),
  fatigue       text check (fatigue in ('fresh', 'normal', 'unusual', 'very')),
  pain          text check (pain in ('none', 'mild', 'affecting', 'stopped')),
  -- Optional, private details the user chose to share
  pain_detail   text check (pain_detail is null or char_length(pain_detail) <= 300),
  sleep         text check (sleep in ('poor', 'ok', 'good')),
  context       text[] not null default '{}',
  notes         text check (notes is null or char_length(notes) <= 1000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.workout_feedback enable row level security;
drop policy if exists "feedback: own" on public.workout_feedback;
create policy "feedback: own" on public.workout_feedback
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.workout_results r where r.id = result_id and r.user_id = (select auth.uid())));

create table if not exists public.strength_logs (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  workout_id    uuid references public.scheduled_workouts (id) on delete set null,
  result_id     uuid references public.workout_results (id) on delete cascade,
  local_date    date not null,
  exercise_key  text not null check (char_length(exercise_key) between 1 and 60),
  set_index     smallint not null check (set_index between 0 and 20),
  reps          smallint check (reps is null or reps between 0 and 200),
  weight_kg     numeric(6, 2) check (weight_kg is null or (weight_kg >= 0 and weight_kg <= 500)),
  duration_s    numeric(6, 1) check (duration_s is null or (duration_s >= 0 and duration_s <= 3600)),
  rpe           smallint check (rpe is null or rpe between 1 and 10),
  skipped       boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists strength_logs_user on public.strength_logs (user_id, exercise_key, local_date desc);
alter table public.strength_logs enable row level security;
drop policy if exists "strength logs: own" on public.strength_logs;
create policy "strength logs: own" on public.strength_logs
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- adaptation & versioning
create table if not exists public.training_adjustments (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.profiles (id) on delete cascade,
  plan_id            uuid not null references public.training_plans (id) on delete cascade,
  trigger            text not null check (char_length(trigger) between 1 and 40),
  trigger_ref        text,
  classification     text not null check (classification in ('minor', 'major', 'safety')),
  status             text not null default 'proposed' check (status in ('proposed', 'applied', 'declined', 'undone', 'expired', 'superseded')),
  title              text not null check (char_length(title) <= 160),
  reason             text not null check (char_length(reason) <= 1200),
  effect             text check (effect is null or char_length(effect) <= 600),
  -- [{workout_id, before, after, revision_after}] — before/after are prescription snapshots
  changes            jsonb not null default '[]'::jsonb check (jsonb_typeof(changes) = 'array'),
  alternative        jsonb,
  rule               text not null,
  algorithm_version  text not null,
  ai_involved        boolean not null default false,
  dedupe_key         text,
  plan_version_before integer,
  plan_version_after  integer,
  created_at         timestamptz not null default now(),
  decided_at         timestamptz,
  undone_at          timestamptz
);
create index if not exists training_adjustments_user on public.training_adjustments (user_id, created_at desc);
create unique index if not exists training_adjustments_dedupe on public.training_adjustments (plan_id, dedupe_key) where dedupe_key is not null;
alter table public.training_adjustments enable row level security;
drop policy if exists "adjustments: own" on public.training_adjustments;
create policy "adjustments: own" on public.training_adjustments
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table if not exists public.training_pauses (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  plan_id       uuid references public.training_plans (id) on delete cascade,
  reason        text not null check (reason in ('injury', 'pain', 'illness', 'fatigue', 'vacation', 'break', 'schedule', 'other')),
  start_date    date not null,
  end_date      date,
  details       jsonb not null default '{}'::jsonb,
  status        text not null default 'active' check (status in ('active', 'ended', 'cancelled')),
  created_at    timestamptz not null default now(),
  ended_at      timestamptz,
  check (end_date is null or end_date >= start_date)
);
create index if not exists training_pauses_user on public.training_pauses (user_id, start_date desc);
alter table public.training_pauses enable row level security;
drop policy if exists "pauses: own" on public.training_pauses;
create policy "pauses: own" on public.training_pauses
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- records, reviews, checklists
create table if not exists public.personal_records (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  record_type   text not null check (char_length(record_type) between 1 and 40),
  distance_km   numeric(8, 3),
  duration_s    numeric(9, 1),
  value         numeric(10, 3),
  achieved_on   date not null,
  source        text not null check (source in ('auto', 'manual', 'race')),
  result_id     uuid references public.workout_results (id) on delete set null,
  race_name     text check (race_name is null or char_length(race_name) <= 100),
  notes         text check (notes is null or char_length(notes) <= 300),
  created_at    timestamptz not null default now()
);
create index if not exists personal_records_user on public.personal_records (user_id, record_type);
alter table public.personal_records enable row level security;
drop policy if exists "records: own" on public.personal_records;
create policy "records: own" on public.personal_records
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table if not exists public.weekly_training_reviews (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  plan_id       uuid references public.training_plans (id) on delete set null,
  week_start    date not null,
  stats         jsonb not null,
  narrative     text,
  ai_generated  boolean not null default false,
  created_at    timestamptz not null default now(),
  unique (user_id, week_start)
);
alter table public.weekly_training_reviews enable row level security;
drop policy if exists "reviews: own" on public.weekly_training_reviews;
create policy "reviews: own" on public.weekly_training_reviews
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table if not exists public.race_checklist_items (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  race_id    uuid not null references public.races (id) on delete cascade,
  category   text not null check (char_length(category) between 1 and 40),
  label      text not null check (char_length(label) between 1 and 160),
  done       boolean not null default false,
  position   smallint not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists race_checklist_race on public.race_checklist_items (race_id, position);
alter table public.race_checklist_items enable row level security;
drop policy if exists "checklist: own" on public.race_checklist_items;
create policy "checklist: own" on public.race_checklist_items
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.races r where r.id = race_id and r.user_id = (select auth.uid())));

-- ---------------------------------------------------------------- shared infrastructure
-- Coach conversations are shared; each belongs to one experience.
alter table public.coach_conversations add column if not exists context text not null default 'fuel';
alter table public.coach_conversations drop constraint if exists coach_conversations_context_check;
alter table public.coach_conversations add constraint coach_conversations_context_check check (context in ('fuel', 'run'));

-- Separate AI cost categories for Fuel Run features.
alter table public.ai_usage_logs drop constraint if exists ai_usage_logs_feature_check;
alter table public.ai_usage_logs add constraint ai_usage_logs_feature_check check (feature in (
  'photo', 'label', 'text', 'correction', 'transcription', 'coach', 'weekly_summary', 'other',
  'run_coach', 'run_plan', 'run_adjust', 'run_screenshot', 'run_weekly', 'run_race'));

-- Fuel Run reminders.
alter table public.notification_preferences drop constraint if exists notification_preferences_kind_check;
alter table public.notification_preferences add constraint notification_preferences_kind_check check (kind in (
  'breakfast', 'lunch', 'dinner', 'water', 'weigh_in', 'weekly_summary',
  'run_workout', 'run_long', 'run_strength', 'run_weekly', 'run_race', 'run_adjustment', 'run_checkin'));

-- ---------------------------------------------------------------- atomic plan creation
-- Archives the current plan (its future, unfinished workouts are cancelled; history stays),
-- then inserts the new plan, its weeks and workouts in one transaction. Runs as the caller (RLS applies).
create or replace function public.fr_create_plan(p_plan jsonb, p_weeks jsonb, p_workouts jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_plan uuid;
  v_start date := (p_plan ->> 'start_date')::date;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;

  update public.exercise_entries e set status = 'cancelled', updated_at = now()
   where e.user_id = v_uid and e.status = 'planned'
     and e.id in (select w.exercise_entry_id from public.scheduled_workouts w
                   join public.training_plans p on p.id = w.plan_id
                  where p.user_id = v_uid and p.status in ('active', 'paused')
                    and w.status = 'scheduled' and w.scheduled_date >= v_start and w.exercise_entry_id is not null);
  update public.scheduled_workouts w set status = 'cancelled', revision = revision + 1
   where w.user_id = v_uid and w.status = 'scheduled' and w.scheduled_date >= v_start
     and w.plan_id in (select id from public.training_plans where user_id = v_uid and status in ('active', 'paused'));
  update public.training_plans set status = 'archived', archived_at = now()
   where user_id = v_uid and status in ('active', 'paused');

  insert into public.training_plans (user_id, goal_type, title, race_id, start_date, end_date, status, methodology_version, inputs, summary, explanation)
  values (v_uid, p_plan ->> 'goal_type', p_plan ->> 'title', nullif(p_plan ->> 'race_id', '')::uuid, v_start, (p_plan ->> 'end_date')::date,
          'active', p_plan ->> 'methodology_version', coalesce(p_plan -> 'inputs', '{}'), coalesce(p_plan -> 'summary', '{}'), p_plan ->> 'explanation')
  returning id into v_plan;

  insert into public.training_weeks (user_id, plan_id, week_number, start_date, phase, planned_km, target_km, is_cutback, focus)
  select v_uid, v_plan, (w ->> 'week_number')::smallint, (w ->> 'start_date')::date, w ->> 'phase',
         coalesce((w ->> 'planned_km')::numeric, 0), (w ->> 'target_km')::numeric, coalesce((w ->> 'is_cutback')::boolean, false), w ->> 'focus'
    from jsonb_array_elements(p_weeks) w;

  insert into public.scheduled_workouts (user_id, plan_id, week_id, plan_version, scheduled_date, kind, type, title, phase,
      planned_distance_km, distance_estimated_km, planned_duration_min, difficulty, is_key, purpose, structure, targets, session, race_id, original)
  select v_uid, v_plan, tw.id, 1, (x ->> 'scheduled_date')::date, x ->> 'kind', x ->> 'type', x ->> 'title', x ->> 'phase',
         (x ->> 'planned_distance_km')::numeric, coalesce((x ->> 'distance_estimated_km')::numeric, 0), (x ->> 'planned_duration_min')::numeric,
         (x ->> 'difficulty')::smallint, coalesce((x ->> 'is_key')::boolean, false), x ->> 'purpose',
         coalesce(x -> 'structure', '[]'), coalesce(x -> 'targets', '{}'), x -> 'session', nullif(x ->> 'race_id', '')::uuid, x
    from jsonb_array_elements(p_workouts) x
    left join public.training_weeks tw on tw.plan_id = v_plan and tw.week_number = (x ->> 'week_number')::smallint;

  update public.races set plan_id = v_plan where user_id = v_uid and id = nullif(p_plan ->> 'race_id', '')::uuid;

  insert into public.training_plan_versions (user_id, plan_id, version, reason, algorithm_version)
  values (v_uid, v_plan, 1, 'Plan created', p_plan ->> 'methodology_version');
  return v_plan;
end $$;

-- ---------------------------------------------------------------- atomic, versioned workout changes
-- Applies a set of prescription changes with optimistic revision checks, bumps the plan
-- version, records the version and the adjustment, and keeps weekly totals consistent.
-- Completed and partial workouts can never be changed here (history is immutable).
create or replace function public.fr_apply_changes(p_plan uuid, p_changes jsonb, p_adjustment jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_version integer;
  v_new integer;
  v_adj uuid := nullif(p_adjustment ->> 'id', '')::uuid;
  c jsonb;
  f jsonb;
  v_count integer;
  v_status text := coalesce(p_adjustment ->> 'status', 'applied');
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select current_version into v_version from public.training_plans where id = p_plan and user_id = v_uid for update;
  if not found then raise exception 'Plan not found' using errcode = 'P0002'; end if;
  v_new := v_version + 1;

  for c in select * from jsonb_array_elements(p_changes) loop
    f := coalesce(c -> 'fields', '{}'::jsonb);
    if c ->> 'op' = 'insert' then
      insert into public.scheduled_workouts (id, user_id, plan_id, week_id, plan_version, scheduled_date, kind, type, title, phase,
          planned_distance_km, distance_estimated_km, planned_duration_min, difficulty, is_key, purpose, structure, targets, session, race_id, original)
      values (coalesce(nullif(c ->> 'id', '')::uuid, gen_random_uuid()), v_uid, p_plan,
              (select id from public.training_weeks where plan_id = p_plan and start_date <= (f ->> 'scheduled_date')::date order by start_date desc limit 1),
              v_new, (f ->> 'scheduled_date')::date, f ->> 'kind', f ->> 'type', f ->> 'title', f ->> 'phase',
              (f ->> 'planned_distance_km')::numeric, coalesce((f ->> 'distance_estimated_km')::numeric, 0), (f ->> 'planned_duration_min')::numeric,
              (f ->> 'difficulty')::smallint, coalesce((f ->> 'is_key')::boolean, false), f ->> 'purpose',
              coalesce(f -> 'structure', '[]'), coalesce(f -> 'targets', '{}'), f -> 'session', nullif(f ->> 'race_id', '')::uuid, f);
      continue;
    end if;
    update public.scheduled_workouts w set
      scheduled_date        = case when f ? 'scheduled_date' then (f ->> 'scheduled_date')::date else w.scheduled_date end,
      week_id               = case when f ? 'scheduled_date' then coalesce((select id from public.training_weeks where plan_id = p_plan and start_date <= (f ->> 'scheduled_date')::date order by start_date desc limit 1), w.week_id) else w.week_id end,
      moved_from            = case when f ? 'moved_from' then nullif(f ->> 'moved_from', '')::date else w.moved_from end,
      type                  = coalesce(f ->> 'type', w.type),
      title                 = coalesce(f ->> 'title', w.title),
      planned_distance_km   = case when f ? 'planned_distance_km' then (f ->> 'planned_distance_km')::numeric else w.planned_distance_km end,
      distance_estimated_km = case when f ? 'distance_estimated_km' then coalesce((f ->> 'distance_estimated_km')::numeric, 0) else w.distance_estimated_km end,
      planned_duration_min  = case when f ? 'planned_duration_min' then (f ->> 'planned_duration_min')::numeric else w.planned_duration_min end,
      difficulty            = case when f ? 'difficulty' then (f ->> 'difficulty')::smallint else w.difficulty end,
      is_key                = case when f ? 'is_key' then (f ->> 'is_key')::boolean else w.is_key end,
      purpose               = case when f ? 'purpose' then f ->> 'purpose' else w.purpose end,
      structure             = case when f ? 'structure' then f -> 'structure' else w.structure end,
      targets               = case when f ? 'targets' then f -> 'targets' else w.targets end,
      session               = case when f ? 'session' then f -> 'session' else w.session end,
      status                = coalesce(f ->> 'status', w.status),
      suspended             = case when f ? 'suspended' then (f ->> 'suspended')::boolean else w.suspended end,
      notes                 = case when f ? 'notes' then f ->> 'notes' else w.notes end,
      revision              = w.revision + 1,
      plan_version          = v_new
    where w.id = (c ->> 'id')::uuid and w.user_id = v_uid and w.plan_id = p_plan
      and w.status not in ('completed', 'partial')
      and (c ->> 'expected_revision' is null or w.revision = (c ->> 'expected_revision')::integer);
    get diagnostics v_count = row_count;
    if v_count = 0 then raise exception 'Workout changed elsewhere' using errcode = '40001'; end if;
  end loop;

  update public.training_weeks tw set planned_km = coalesce((
    select sum(s.planned_distance_km) from public.scheduled_workouts s
     where s.week_id = tw.id and s.kind in ('run', 'race') and s.status <> 'cancelled'), 0)
   where tw.plan_id = p_plan;

  update public.training_plans set current_version = v_new where id = p_plan;

  if v_adj is null then
    insert into public.training_adjustments (user_id, plan_id, trigger, trigger_ref, classification, status, title, reason, effect, changes, alternative,
        rule, algorithm_version, ai_involved, dedupe_key, plan_version_before, plan_version_after, decided_at)
    values (v_uid, p_plan, coalesce(p_adjustment ->> 'trigger', 'manual'), p_adjustment ->> 'trigger_ref', coalesce(p_adjustment ->> 'classification', 'minor'),
            v_status, coalesce(p_adjustment ->> 'title', 'Plan updated'), coalesce(p_adjustment ->> 'reason', 'Plan updated'), p_adjustment ->> 'effect',
            coalesce(p_adjustment -> 'changes', '[]'), p_adjustment -> 'alternative', coalesce(p_adjustment ->> 'rule', 'manual'),
            coalesce(p_adjustment ->> 'algorithm_version', 'manual'), coalesce((p_adjustment ->> 'ai_involved')::boolean, false),
            p_adjustment ->> 'dedupe_key', v_version, v_new, now())
    returning id into v_adj;
  else
    update public.training_adjustments set
      status = v_status,
      changes = coalesce(p_adjustment -> 'changes', changes),
      plan_version_before = case when v_status = 'applied' then v_version else plan_version_before end,
      plan_version_after = case when v_status = 'applied' then v_new else plan_version_after end,
      decided_at = case when v_status = 'applied' then now() else decided_at end,
      undone_at = case when v_status = 'undone' then now() else undone_at end
    where id = v_adj and user_id = v_uid;
    if not found then raise exception 'Adjustment not found' using errcode = 'P0002'; end if;
  end if;

  insert into public.training_plan_versions (user_id, plan_id, version, reason, adjustment_id, algorithm_version)
  values (v_uid, p_plan, v_new, left(coalesce(p_adjustment ->> 'title', 'Plan updated'), 300), v_adj, coalesce(p_adjustment ->> 'algorithm_version', 'manual'));

  return jsonb_build_object('version', v_new, 'adjustment_id', v_adj);
end $$;

revoke all on function public.fr_create_plan(jsonb, jsonb, jsonb) from public, anon;
revoke all on function public.fr_apply_changes(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.fr_create_plan(jsonb, jsonb, jsonb) to authenticated;
grant execute on function public.fr_apply_changes(uuid, jsonb, jsonb) to authenticated;
