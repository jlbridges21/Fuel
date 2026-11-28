-- =============================================================================
-- Fuel: activity sync & adjustment fixes (additive, non-destructive).
--   * Per-workout calorie override and exclusion (respected by future syncs)
--   * Per-day manual activity override
--   * "override" adjustment mode and protein share for extra calories
--   * Daily activity upserts never replace a known value with a missing one
-- Safe to run more than once.
-- =============================================================================

alter table public.exercise_entries
  add column if not exists override_kcal numeric(7, 1) check (override_kcal is null or override_kcal between 0 and 5000),
  add column if not exists excluded boolean not null default false;

alter table public.daily_activity_plans
  add column if not exists override_kcal numeric(7, 1) check (override_kcal is null or override_kcal between 0 and 5000);

alter table public.activity_settings drop constraint if exists activity_settings_mode_check;
alter table public.activity_settings add constraint activity_settings_mode_check
  check (mode in ('fixed', 'wearable', 'manual', 'override'));
alter table public.activity_settings
  add column if not exists protein_pct numeric(5, 2) not null default 0 check (protein_pct between 0 and 100);
alter table public.activity_settings alter column macro_mode set default 'carbs_fats';

-- Newer snapshots win, but a metric the source didn't send this time keeps its previous value.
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
    timezone = excluded.timezone,
    active_kcal = coalesce(excluded.active_kcal, d.active_kcal),
    resting_kcal = coalesce(excluded.resting_kcal, d.resting_kcal),
    total_kcal = coalesce(excluded.total_kcal, d.total_kcal),
    steps = coalesce(excluded.steps, d.steps),
    exercise_min = coalesce(excluded.exercise_min, d.exercise_min),
    distance_km = coalesce(excluded.distance_km, d.distance_km),
    metadata = excluded.metadata, snapshot_at = excluded.snapshot_at, synced_at = now()
  where d.snapshot_at <= excluded.snapshot_at
  returning case when xmax = 0 then 'inserted' else 'updated' end into v_result;
  return coalesce(v_result, 'stale_ignored');
end $$;
revoke all on function public.upsert_daily_activity from public, anon, authenticated;
