-- =============================================================================
-- Goals & targets history: a snapshot of every saved version of a user's
-- targets (calories, macros, advanced settings, goal, activity, target weight)
-- so a previous version can be restored. The app keeps the 11 newest per user
-- (the current version + the 10 before it). Additive and safe to run twice.
-- =============================================================================
create table if not exists public.goal_history (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  snapshot    jsonb not null,
  reason      text not null default 'saved' check (reason in ('saved', 'restored', 'recommendation', 'previous')),
  created_at  timestamptz not null default now()
);
create index if not exists goal_history_user_created on public.goal_history (user_id, created_at desc);
alter table public.goal_history enable row level security;
drop policy if exists "goal history: own" on public.goal_history;
create policy "goal history: own" on public.goal_history
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
