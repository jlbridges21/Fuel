-- =============================================================================
-- Fuel: duplicate workout reconciliation (additive, non-destructive).
-- One row per pair of workouts that look like the same session. Both workout
-- records are always kept; the row records how they were reconciled so the
-- decision survives syncs and is never asked twice.
-- Safe to run more than once.
-- =============================================================================

create table if not exists public.workout_duplicates (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  local_date    date not null,
  -- "kept" is the record whose calories count; "other" is linked to it (matched_entry_id) or excluded.
  manual_id     uuid not null references public.exercise_entries (id) on delete cascade,
  imported_id   uuid not null references public.exercise_entries (id) on delete cascade,
  confidence    text not null check (confidence in ('high', 'uncertain')),
  status        text not null check (status in ('auto', 'pending', 'resolved')),
  resolution    text check (resolution in ('keep_imported', 'keep_manual', 'keep_both')),
  notified      boolean not null default false,
  created_at    timestamptz not null default now(),
  resolved_at   timestamptz,
  unique (manual_id, imported_id)
);
create index if not exists workout_duplicates_user_date on public.workout_duplicates (user_id, local_date);
alter table public.workout_duplicates enable row level security;
drop policy if exists "own duplicates" on public.workout_duplicates;
create policy "own duplicates" on public.workout_duplicates
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
