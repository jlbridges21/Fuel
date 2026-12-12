-- =============================================================================
-- Point & Eat: open sign-up with a free trial, subscription plans, and the
-- early-access (waitlist) list. Additive and safe to run more than once.
-- Run in the Supabase SQL Editor BEFORE deploying the matching app code.
-- =============================================================================

-- 1. Open sign-up -----------------------------------------------------------------
-- Anyone can now create an account (it starts on the free trial). The
-- approved_emails table stays: it still grants the admin role to listed emails.
drop trigger if exists on_auth_user_before_insert on auth.users;

-- 2. Plans -------------------------------------------------------------------------
-- trial:   free trial, limited to trial_scan_limit AI scans in total
-- monthly / annual: paying subscribers (set by an admin until in-app purchase exists)
-- comp:    complimentary full access (family, testers, press)
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'plan') then
    alter table public.profiles add column plan text not null default 'trial';
    -- Everyone who joined during the private beta keeps full access (first run only).
    update public.profiles set plan = 'comp';
  end if;
end $$;
alter table public.profiles add column if not exists trial_scan_limit integer not null default 50;
alter table public.profiles add column if not exists plan_updated_at timestamptz;
alter table public.profiles add column if not exists plan_updated_by uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_plan_check') then
    alter table public.profiles add constraint profiles_plan_check check (plan in ('trial', 'monthly', 'annual', 'comp'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_trial_scan_limit_check') then
    alter table public.profiles add constraint profiles_trial_scan_limit_check check (trial_scan_limit between 0 and 10000);
  end if;
end $$;

-- End users may never change their own plan or scan limit.
create or replace function public.protect_profile_columns()
returns trigger language plpgsql as $$
begin
  if public.is_end_user_request() then
    if new.role is distinct from old.role
       or new.status is distinct from old.status
       or new.email is distinct from old.email
       or new.id is distinct from old.id
       or new.plan is distinct from old.plan
       or new.trial_scan_limit is distinct from old.trial_scan_limit
       or new.plan_updated_at is distinct from old.plan_updated_at
       or new.plan_updated_by is distinct from old.plan_updated_by then
      raise exception 'Not allowed to modify protected profile fields' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

-- Fast count of a user's scans (photo, label and text/voice estimates).
create index if not exists ai_usage_user_feature on public.ai_usage_logs (user_id, feature);

-- 3. Early-access requests (marketing site waitlist) ---------------------------------
-- Server-only: RLS on with no policies, so only the service role can read or write.
create table if not exists public.early_access_requests (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  first_name      text not null check (char_length(first_name) between 1 and 60),
  email           text not null unique check (email = lower(email) and char_length(email) <= 200),
  age_range       text check (age_range in ('18-24', '25-34', '35-44', '45-54', '55-64', '65+')),
  goal            text check (goal in ('lose', 'maintain', 'build', 'health', 'performance', 'curious')),
  platform        text check (platform in ('iphone', 'android', 'both')),
  tracking_now    text check (tracking_now in ('app', 'notes', 'tried_quit', 'never')),
  heard_from      text check (heard_from is null or char_length(heard_from) <= 80),
  wish            text check (wish is null or char_length(wish) <= 500),
  marketing_opt_in boolean not null default false,
  source          text check (source is null or char_length(source) <= 200),
  status          text not null default 'new' check (status in ('new', 'contacted', 'invited', 'joined', 'removed')),
  admin_note      text check (admin_note is null or char_length(admin_note) <= 500)
);
alter table public.early_access_requests enable row level security;
create index if not exists early_access_created on public.early_access_requests (created_at desc);
drop trigger if exists early_access_updated_at on public.early_access_requests;
create trigger early_access_updated_at before update on public.early_access_requests
  for each row execute function public.set_updated_at();
