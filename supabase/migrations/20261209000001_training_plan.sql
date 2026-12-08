-- =============================================================================
-- Training plan: a user's training calendar feed (e.g. Runna's calendar sync)
-- and the upcoming sessions read from it. Used only to shift carbs/protein
-- around long runs and lifting days. Additive and safe to run twice.
-- =============================================================================
create table if not exists public.training_calendars (
  user_id         uuid primary key references public.profiles (id) on delete cascade,
  provider        text not null default 'runna' check (provider in ('runna', 'ical')),
  -- The feed URL is a secret (anyone with it can read the plan): stored encrypted.
  encrypted_url   text not null,
  url_hash        text not null,
  status          text not null default 'connected' check (status in ('connected', 'error')),
  last_synced_at  timestamptz,
  last_error      text check (last_error is null or char_length(last_error) <= 300),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
alter table public.training_calendars enable row level security;
drop policy if exists "training calendars: own" on public.training_calendars;
create policy "training calendars: own" on public.training_calendars
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table if not exists public.training_sessions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  source        text not null default 'calendar' check (source in ('calendar')),
  uid           text not null check (char_length(uid) <= 200),
  local_date    date not null,
  start_at      text check (start_at is null or char_length(start_at) <= 40),
  title         text not null check (char_length(title) <= 120),
  kind          text not null check (kind in ('run', 'strength', 'other')),
  distance_km   numeric(7, 2) check (distance_km is null or (distance_km > 0 and distance_km < 400)),
  duration_min  numeric(6, 1) check (duration_min is null or (duration_min > 0 and duration_min < 600)),
  is_long       boolean not null default false,
  created_at    timestamptz not null default now(),
  unique (user_id, source, uid, local_date)
);
create index if not exists training_sessions_user_date on public.training_sessions (user_id, local_date);
alter table public.training_sessions enable row level security;
drop policy if exists "training sessions: own" on public.training_sessions;
create policy "training sessions: own" on public.training_sessions
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
