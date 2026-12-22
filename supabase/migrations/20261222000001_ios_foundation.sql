-- =============================================================================
-- Point & Eat: iPhone app foundation.
--   1. Per-user monthly AI budget (replaces the app-wide cutoff)
--   2. Consent records (AI processing, Terms + 18+)
--   3. Apple push tokens alongside web push subscriptions
--   4. Sign in with Apple token storage (needed to revoke on deletion)
--   5. Idempotent water and weigh-in logging for the offline outbox
--   6. Erasing leftover personal details when an account is deleted
--
-- Additive and safe to run more than once. Run it in the Supabase SQL Editor
-- BEFORE deploying the matching app code. The version of the site that is live
-- today keeps working after this runs: nothing it uses is removed or changed.
-- =============================================================================

-- 1. Per-user AI budget ---------------------------------------------------------------
-- The old reserve_ai_budget() stays so the previously deployed code keeps working.
create index if not exists ai_usage_user_month on public.ai_usage_logs (user_id, created_at) include (status, estimated_cost_usd, reserved_cost_usd);

-- What one user has used this UTC calendar month, including requests in flight.
-- A request that never reported back is assumed to have cost what it reserved.
create or replace function public.user_ai_month_spend(p_user_id uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when status = 'pending' then reserved_cost_usd else estimated_cost_usd end), 0)
    from ai_usage_logs
   where user_id = p_user_id
     and status in ('pending', 'success', 'error')
     and created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'
$$;
revoke all on function public.user_ai_month_spend(uuid) from public, anon, authenticated;
grant execute on function public.user_ai_month_spend(uuid) to service_role;

-- Atomically reserve part of one user's monthly AI budget. The lock is per user,
-- so parallel requests from one person are counted one at a time and nobody else waits.
create or replace function public.reserve_user_ai_budget(
  p_user_id uuid,
  p_request_id uuid,
  p_feature text,
  p_provider text,
  p_model text,
  p_estimated_cost numeric,
  p_user_monthly_budget numeric,
  p_per_minute_limit integer,
  p_per_hour_limit integer
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_used numeric;
  v_minute integer;
  v_hour integer;
  v_id uuid;
begin
  if p_user_id is null then
    raise exception 'user required' using errcode = '22004';
  end if;
  perform pg_advisory_xact_lock(hashtext('fuel_ai_user_budget'), hashtext(p_user_id::text));

  select count(*) filter (where created_at > now() - interval '1 minute'), count(*)
    into v_minute, v_hour
    from ai_usage_logs
   where user_id = p_user_id and created_at > now() - interval '1 hour';
  if v_minute >= p_per_minute_limit or v_hour >= p_per_hour_limit then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;

  v_used := public.user_ai_month_spend(p_user_id);
  if v_used + greatest(p_estimated_cost, 0) > p_user_monthly_budget then
    insert into ai_usage_logs (user_id, request_id, feature, provider, model, status, error_category, completed_at)
    values (p_user_id, p_request_id, p_feature, p_provider, p_model, 'blocked', 'user_budget', now());
    return jsonb_build_object('ok', false, 'reason', 'budget', 'used', v_used);
  end if;

  insert into ai_usage_logs (user_id, request_id, feature, provider, model, status, reserved_cost_usd)
  values (p_user_id, p_request_id, p_feature, p_provider, p_model, 'pending', greatest(p_estimated_cost, 0))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'used', v_used);
end $$;
revoke all on function public.reserve_user_ai_budget(uuid, uuid, text, text, text, numeric, numeric, integer, integer) from public, anon, authenticated;
grant execute on function public.reserve_user_ai_budget(uuid, uuid, text, text, text, numeric, numeric, integer, integer) to service_role;

-- A crashed or timed-out request may still have been billed by the provider, so
-- closing one out keeps its reserved cost instead of making it free.
create or replace function public.expire_stale_ai_reservations()
returns integer language sql security definer set search_path = public as $$
  with u as (
    update ai_usage_logs
       set status = 'error', error_category = 'abandoned', completed_at = now(), estimated_cost_usd = reserved_cost_usd
     where status = 'pending' and created_at < now() - interval '15 minutes'
    returning 1
  ) select count(*)::integer from u
$$;
revoke all on function public.expire_stale_ai_reservations() from public, anon, authenticated;
grant execute on function public.expire_stale_ai_reservations() to service_role;

-- Whole-app AI spend for the admin screens. Information only: nothing is blocked by it.
create or replace function public.ai_spend_totals(p_user_budget numeric)
returns jsonb language sql stable security definer set search_path = public as $$
  with m as (
    select user_id, sum(estimated_cost_usd) as spent
      from ai_usage_logs
     where status in ('success', 'error')
       and created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'
     group by user_id
  )
  select jsonb_build_object(
    'spent_month', coalesce((select sum(spent) from m), 0),
    'spent_today', coalesce((select sum(estimated_cost_usd) from ai_usage_logs
       where status in ('success', 'error')
         and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'), 0),
    'users_this_month', (select count(*) from m where user_id is not null),
    'users_near_limit', (select count(*) from m where user_id is not null and spent >= p_user_budget * 0.8),
    'users_blocked', (select count(distinct user_id) from ai_usage_logs
       where status = 'blocked' and error_category = 'user_budget'
         and created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc')
  )
$$;
revoke all on function public.ai_spend_totals(numeric) from public, anon, authenticated;
grant execute on function public.ai_spend_totals(numeric) to service_role;

-- 2. Consent records ------------------------------------------------------------------
-- Append-only: the newest row per (user, kind) is the current choice. Written only by the server.
create table if not exists public.user_consents (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('ai_processing', 'terms')),
  version     text not null check (char_length(version) between 1 and 40),
  granted     boolean not null,
  source      text not null default 'web' check (source in ('web', 'ios')),
  created_at  timestamptz not null default now()
);
create index if not exists user_consents_latest on public.user_consents (user_id, kind, id desc);
alter table public.user_consents enable row level security;
drop policy if exists "consents: read own" on public.user_consents;
create policy "consents: read own" on public.user_consents
  for select to authenticated using (user_id = (select auth.uid()));

-- 3. Apple push tokens ------------------------------------------------------------------
-- Same table as web push, so segments, reminders and admin counts include iPhones.
-- An iPhone row has endpoint 'apns:<token>' and no web-push keys.
alter table public.push_subscriptions add column if not exists platform text not null default 'web';
alter table public.push_subscriptions add column if not exists environment text;
alter table public.push_subscriptions alter column p256dh drop not null;
alter table public.push_subscriptions alter column auth drop not null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'push_subscriptions_platform_check') then
    alter table public.push_subscriptions add constraint push_subscriptions_platform_check check (
      (platform = 'web' and p256dh is not null and auth is not null)
      or (platform = 'ios' and endpoint ~ '^apns:[0-9a-f]{32,200}$' and environment in ('sandbox', 'production'))
    );
  end if;
end $$;

-- 4. Sign in with Apple -----------------------------------------------------------------
-- Encrypted refresh token, kept only so access can be revoked when the account is deleted.
create table if not exists public.apple_accounts (
  user_id            uuid primary key references public.profiles (id) on delete cascade,
  refresh_token_enc  text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
alter table public.apple_accounts enable row level security;

-- 5. Idempotent offline logging ------------------------------------------------------------
alter table public.water_entries add column if not exists client_request_id uuid;
alter table public.weight_entries add column if not exists client_request_id uuid;
create unique index if not exists water_entries_request on public.water_entries (user_id, client_request_id) where client_request_id is not null;
create unique index if not exists weight_entries_request on public.weight_entries (user_id, client_request_id) where client_request_id is not null;

-- 6. Account deletion ------------------------------------------------------------------------
-- Rows that outlive the account for bookkeeping (messages sent, billing events, audit
-- entries) lose everything that identifies the person. Everything else cascades when the
-- auth user is deleted.
create or replace function public.erase_user_traces(p_user_id uuid, p_email text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(coalesce(p_email, ''));
begin
  update message_log set to_email = null, subject = null, meta = '{}'::jsonb, error = null
   where user_id = p_user_id or (v_email <> '' and lower(to_email) = v_email);
  update revenuecat_events set payload = '{}'::jsonb, app_user_id = null, error = null
   where user_id = p_user_id or app_user_id = p_user_id::text;
  update admin_audit_log set target_id = null, before = null, after = null, reason = null
   where target_id = p_user_id::text or (v_email <> '' and lower(target_id) = v_email);
  update app_error_logs set detail = null where user_id = p_user_id;
  if v_email <> '' then
    delete from early_access_requests where email = v_email;
    delete from email_suppressions where email = v_email;
    delete from approved_emails where email = v_email;
  end if;
end $$;
revoke all on function public.erase_user_traces(uuid, text) from public, anon, authenticated;
grant execute on function public.erase_user_traces(uuid, text) to service_role;
