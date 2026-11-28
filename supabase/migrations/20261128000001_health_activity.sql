-- =============================================================================
-- Fuel — health integrations, activity-based goals, workouts, weight sources
-- Additive migration: existing data is preserved.
-- =============================================================================

-- ---------------------------------------------------------------- weight sources
alter table public.weight_entries
  add column if not exists source text not null default 'manual' check (source in ('manual', 'apple_health', 'garmin')),
  add column if not exists external_id text,
  add column if not exists timezone text,
  add column if not exists excluded boolean not null default false,
  add column if not exists updated_at timestamptz not null default now();
create unique index if not exists weight_entries_source_ext on public.weight_entries (user_id, source, external_id) where external_id is not null;

-- ---------------------------------------------------------------- workouts (extends exercise_entries)
alter table public.exercise_entries drop constraint if exists exercise_entries_activity_check;
alter table public.exercise_entries add constraint exercise_entries_activity_check
  check (activity in ('walking', 'running', 'cycling', 'strength', 'swimming', 'hiking', 'hiit', 'elliptical', 'rowing', 'sports', 'other'));
alter table public.exercise_entries drop constraint if exists exercise_entries_calories_source_check;
alter table public.exercise_entries add constraint exercise_entries_calories_source_check
  check (calories_source in ('manual', 'estimate', 'imported'));
alter table public.exercise_entries
  add column if not exists status text not null default 'completed' check (status in ('planned', 'completed', 'cancelled')),
  add column if not exists intensity text check (intensity in ('light', 'moderate', 'vigorous')),
  add column if not exists pace_min_per_km numeric(6, 2),
  add column if not exists estimate jsonb,
  add column if not exists source text not null default 'manual' check (source in ('manual', 'apple_health', 'garmin')),
  add column if not exists external_id text,
  add column if not exists matched_entry_id uuid references public.exercise_entries (id) on delete set null,
  add column if not exists template_id uuid,
  add column if not exists completed_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();
create unique index if not exists exercise_entries_source_ext on public.exercise_entries (user_id, source, external_id) where external_id is not null;

create table if not exists public.workout_templates (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 80),
  activity      text not null,
  duration_min  numeric(6, 1),
  distance_km   numeric(7, 3),
  intensity     text check (intensity in ('light', 'moderate', 'vigorous')),
  calories      numeric(7, 1),
  created_at    timestamptz not null default now()
);
alter table public.workout_templates enable row level security;
create policy "templates: own" on public.workout_templates
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table if not exists public.daily_activity_plans (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  local_date  date not null,
  plan        text check (plan in ('rest', 'workout', 'unsure')),
  dismissed   boolean not null default false,
  updated_at  timestamptz not null default now(),
  primary key (user_id, local_date)
);
alter table public.daily_activity_plans enable row level security;
create policy "plans: own" on public.daily_activity_plans
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- activity adjustment settings (versioned like goals)
create table if not exists public.activity_settings (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references public.profiles (id) on delete cascade,
  effective_from        date not null,
  primary_source        text not null default 'manual' check (primary_source in ('manual', 'apple_health', 'garmin')),
  mode                  text not null default 'fixed' check (mode in ('fixed', 'wearable', 'manual')),
  eat_back_pct          numeric(5, 2) not null default 50 check (eat_back_pct between 0 and 100),
  baseline_kcal         numeric(7, 1) not null default 0 check (baseline_kcal between 0 and 3000),
  workout_allowance_kcal numeric(7, 1) not null default 0 check (workout_allowance_kcal between 0 and 3000),
  base_includes         text not null default 'unknown' check (base_includes in ('excludes_workouts', 'includes_routine', 'unknown')),
  planned_adjust        boolean not null default true,
  max_adjust_kcal       numeric(7, 1) check (max_adjust_kcal is null or max_adjust_kcal between 0 and 5000),
  macro_mode            text not null default 'calories' check (macro_mode in ('calories', 'carbs', 'carbs_fats', 'custom')),
  carb_pct              numeric(5, 2) not null default 70 check (carb_pct between 0 and 100),
  fat_pct               numeric(5, 2) not null default 30 check (fat_pct between 0 and 100),
  created_at            timestamptz not null default now(),
  unique (user_id, effective_from)
);
alter table public.activity_settings enable row level security;
create policy "activity settings: own" on public.activity_settings
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Carry over the earlier "add exercise calories" goal option as a manual 50% setting.
insert into public.activity_settings (user_id, effective_from, mode, eat_back_pct)
select distinct on (user_id) user_id, '2000-01-01', 'manual', 50
from public.nutrition_goals where exercise_adjust_enabled
order by user_id, effective_from desc
on conflict do nothing;

-- ---------------------------------------------------------------- imported daily activity (one row per user/day/source)
create table if not exists public.daily_activity (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  source          text not null check (source in ('apple_health', 'garmin')),
  local_date      date not null,
  timezone        text,
  active_kcal     numeric(8, 1) check (active_kcal is null or active_kcal between 0 and 20000),
  resting_kcal    numeric(8, 1) check (resting_kcal is null or resting_kcal between 0 and 10000),
  total_kcal      numeric(8, 1) check (total_kcal is null or total_kcal between 0 and 30000),
  steps           integer check (steps is null or steps between 0 and 300000),
  exercise_min    numeric(6, 1) check (exercise_min is null or exercise_min between 0 and 1440),
  distance_km     numeric(8, 3) check (distance_km is null or distance_km between 0 and 1000),
  metadata        jsonb not null default '{}'::jsonb,
  snapshot_at     timestamptz not null,
  synced_at       timestamptz not null default now(),
  unique (user_id, source, local_date)
);
create index if not exists daily_activity_user_date on public.daily_activity (user_id, local_date);
alter table public.daily_activity enable row level security;
-- Users may read and delete their own imported data; writes happen server-side.
create policy "daily activity: read own" on public.daily_activity for select to authenticated using (user_id = (select auth.uid()));
create policy "daily activity: delete own" on public.daily_activity for delete to authenticated using (user_id = (select auth.uid()));

-- Idempotent, order-safe upsert: an older snapshot never overwrites a newer one.
create or replace function public.upsert_daily_activity(p_user uuid, p_source text, p_row jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare v_result text;
begin
  insert into daily_activity as d (user_id, source, local_date, timezone, active_kcal, resting_kcal, total_kcal, steps, exercise_min, distance_km, metadata, snapshot_at, synced_at)
  values (
    p_user, p_source, (p_row->>'local_date')::date, p_row->>'timezone',
    (p_row->>'active_kcal')::numeric, (p_row->>'resting_kcal')::numeric, (p_row->>'total_kcal')::numeric,
    (p_row->>'steps')::numeric::integer, (p_row->>'exercise_min')::numeric, (p_row->>'distance_km')::numeric,
    coalesce(p_row->'metadata', '{}'::jsonb), (p_row->>'snapshot_at')::timestamptz, now()
  )
  on conflict (user_id, source, local_date) do update set
    timezone = excluded.timezone, active_kcal = excluded.active_kcal, resting_kcal = excluded.resting_kcal,
    total_kcal = excluded.total_kcal, steps = excluded.steps, exercise_min = excluded.exercise_min,
    distance_km = excluded.distance_km, metadata = excluded.metadata, snapshot_at = excluded.snapshot_at, synced_at = now()
  where d.snapshot_at <= excluded.snapshot_at
  returning case when xmax = 0 then 'inserted' else 'updated' end into v_result;
  return coalesce(v_result, 'stale_ignored');
end $$;
revoke all on function public.upsert_daily_activity from public, anon, authenticated;

-- ---------------------------------------------------------------- integrations, credentials, pairing, logs
create table if not exists public.health_integrations (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.profiles (id) on delete cascade,
  provider          text not null check (provider in ('apple_health', 'garmin')),
  method            text not null check (method in ('shortcut', 'personal_api')),
  status            text not null default 'pending' check (status in ('pending', 'connected', 'error', 'disconnected')),
  encrypted_credentials text,            -- AES-256-GCM, server-side only
  credential_expires_at timestamptz,
  capabilities      jsonb not null default '{}'::jsonb,
  last_success_at   timestamptz,
  last_attempt_at   timestamptz,
  last_error        text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (user_id, provider)
);
alter table public.health_integrations enable row level security;
-- No direct client access: the API returns sanitized status (never credentials).

create table if not exists public.health_sync_credentials (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  integration_id  uuid not null references public.health_integrations (id) on delete cascade,
  token_hash      text not null unique,
  token_hint      text not null,
  device_label    text,
  created_at      timestamptz not null default now(),
  last_used_at    timestamptz,
  revoked_at      timestamptz
);
alter table public.health_sync_credentials enable row level security;

create table if not exists public.health_pairing_codes (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  code_hash    text not null unique,
  expires_at   timestamptz not null,
  redeemed_at  timestamptz,
  attempts     integer not null default 0,
  created_at   timestamptz not null default now()
);
alter table public.health_pairing_codes enable row level security;

create table if not exists public.health_sync_logs (
  id              bigint generated always as identity primary key,
  user_id         uuid references public.profiles (id) on delete cascade,
  integration_id  uuid references public.health_integrations (id) on delete set null,
  provider        text not null,
  status          text not null check (status in ('success', 'error', 'rejected')),
  records         integer not null default 0,
  error           text,
  created_at      timestamptz not null default now()
);
create index if not exists health_sync_logs_created on public.health_sync_logs (created_at desc);
alter table public.health_sync_logs enable row level security;
