-- =============================================================================
-- Point & Eat: founder + staff admin platform (admin.pointandeat.com).
--   roles (owner/staff), audit log, product events, attribution, user facts,
--   saved segments, RevenueCat billing, email/push messaging, automations,
--   broadcasts, admin digests.
-- Additive and idempotent: safe to run more than once. Run AFTER
-- 20261212000001_open_signup_plans_waitlist.sql.
--
-- Every table here is server-only: RLS on, no policies for anon/authenticated,
-- so only the service role (the app's server) can read or write them.
-- =============================================================================

-- 1. Roles ---------------------------------------------------------------------------
-- super_admin = Owner (full access). staff = support + read-only analytics.
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'profiles_role_check') then
    alter table public.profiles drop constraint profiles_role_check;
  end if;
  alter table public.profiles add constraint profiles_role_check check (role in ('user', 'staff', 'super_admin'));
end $$;

do $$
begin
  if exists (select 1 from pg_constraint where conname = 'approved_emails_grant_role_check') then
    alter table public.approved_emails drop constraint approved_emails_grant_role_check;
  end if;
  alter table public.approved_emails add constraint approved_emails_grant_role_check check (grant_role in ('user', 'staff', 'super_admin'));
end $$;

create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'super_admin' and status = 'active')
$$;

create or replace function public.is_staff_or_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('staff', 'super_admin') and status = 'active')
$$;

-- 2. Shared key/value state (cron cursors, last runs, ops settings) ------------------
create table if not exists public.ops_state (
  key         text primary key check (char_length(key) <= 100),
  value       jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);
alter table public.ops_state enable row level security;

-- 3. Audit log -----------------------------------------------------------------------
create table if not exists public.admin_audit_log (
  id           bigint generated always as identity primary key,
  actor_id     uuid references public.profiles (id) on delete set null,
  actor_email  text,
  actor_role   text,
  action       text not null check (char_length(action) <= 100),
  target_type  text check (target_type is null or char_length(target_type) <= 50),
  target_id    text check (target_id is null or char_length(target_id) <= 200),
  before       jsonb,
  after        jsonb,
  reason       text check (reason is null or char_length(reason) <= 500),
  ip           text check (ip is null or char_length(ip) <= 100),
  created_at   timestamptz not null default now()
);
alter table public.admin_audit_log enable row level security;
create index if not exists admin_audit_created on public.admin_audit_log (created_at desc);
create index if not exists admin_audit_target on public.admin_audit_log (target_type, target_id, created_at desc);
create index if not exists admin_audit_actor on public.admin_audit_log (actor_id, created_at desc);

-- 4. Product events ------------------------------------------------------------------
-- Counts and timestamps only: never what someone ate, weighed or photographed.
create table if not exists public.events (
  id            bigint generated always as identity primary key,
  user_id       uuid references public.profiles (id) on delete cascade,
  anonymous_id  text check (anonymous_id is null or char_length(anonymous_id) <= 100),
  name          text not null check (name ~ '^[a-z][a-z0-9_]{1,59}$'),
  props         jsonb not null default '{}'::jsonb,
  source        text not null default 'server' check (source in ('app', 'server', 'marketing', 'revenuecat', 'resend', 'admin', 'backfill')),
  occurred_at   timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  dedupe_key    text check (dedupe_key is null or char_length(dedupe_key) <= 200)
);
alter table public.events enable row level security;
create index if not exists events_name_time on public.events (name, occurred_at desc);
create index if not exists events_user_time on public.events (user_id, occurred_at desc);
create index if not exists events_user_name_time on public.events (user_id, name, occurred_at desc);
create unique index if not exists events_dedupe on public.events (dedupe_key) where dedupe_key is not null;

-- signed_up is recorded by the database the moment a profile is created.
create or replace function public.ops_profile_signed_up()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.events (user_id, name, source, occurred_at, dedupe_key)
  values (new.id, 'signed_up', 'server', coalesce(new.created_at, now()), 'signed_up:' || new.id)
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists profiles_signed_up_event on public.profiles;
create trigger profiles_signed_up_event after insert on public.profiles
  for each row execute function public.ops_profile_signed_up();

-- onboarding_completed when the flag flips to true.
create or replace function public.ops_profile_onboarded()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.onboarding_completed and not coalesce(old.onboarding_completed, false) then
    insert into public.events (user_id, name, source, dedupe_key)
    values (new.id, 'onboarding_completed', 'server', 'onboarding_completed:' || new.id)
    on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists profiles_onboarded_event on public.profiles;
create trigger profiles_onboarded_event after update of onboarding_completed on public.profiles
  for each row execute function public.ops_profile_onboarded();

-- meal_logged: only the logging method, never what was eaten.
create or replace function public.ops_food_entry_logged()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.events (user_id, name, props, source, occurred_at, dedupe_key)
  values (new.user_id, 'meal_logged', jsonb_build_object('method', new.method), 'server', new.created_at, 'meal:' || new.id)
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists food_entries_logged_event on public.food_entries;
create trigger food_entries_logged_event after insert on public.food_entries
  for each row execute function public.ops_food_entry_logged();

-- push_enabled when a user's first device subscribes; push_disabled when the last one goes.
create or replace function public.ops_push_subscription_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.push_subscriptions where user_id = new.user_id) = 1 then
      insert into public.events (user_id, name, source) values (new.user_id, 'push_enabled', 'server');
    end if;
    return new;
  end if;
  if not exists (select 1 from public.push_subscriptions where user_id = old.user_id)
     and exists (select 1 from public.profiles where id = old.user_id) then
    insert into public.events (user_id, name, source) values (old.user_id, 'push_disabled', 'server');
  end if;
  return old;
end $$;
drop trigger if exists push_subscriptions_event on public.push_subscriptions;
create trigger push_subscriptions_event after insert or delete on public.push_subscriptions
  for each row execute function public.ops_push_subscription_changed();

-- 5. Attribution + marketing spend ---------------------------------------------------
create table if not exists public.user_attribution (
  user_id         uuid primary key references public.profiles (id) on delete cascade,
  utm_source      text check (utm_source is null or char_length(utm_source) <= 200),
  utm_medium      text check (utm_medium is null or char_length(utm_medium) <= 200),
  utm_campaign    text check (utm_campaign is null or char_length(utm_campaign) <= 200),
  utm_content     text check (utm_content is null or char_length(utm_content) <= 200),
  utm_term        text check (utm_term is null or char_length(utm_term) <= 200),
  referrer        text check (referrer is null or char_length(referrer) <= 500),
  referrer_host   text check (referrer_host is null or char_length(referrer_host) <= 200),
  landing_path    text check (landing_path is null or char_length(landing_path) <= 500),
  blog_slug       text check (blog_slug is null or char_length(blog_slug) <= 200),
  install_source  text check (install_source is null or char_length(install_source) <= 200),
  first_seen_at   timestamptz,
  created_at      timestamptz not null default now()
);
alter table public.user_attribution enable row level security;
create index if not exists user_attribution_source on public.user_attribution (utm_source, utm_medium);

create table if not exists public.marketing_spend (
  id          uuid primary key default gen_random_uuid(),
  spend_date  date not null,
  channel     text not null check (char_length(channel) between 1 and 100),
  amount_usd  numeric(12, 2) not null check (amount_usd >= 0),
  notes       text check (notes is null or char_length(notes) <= 500),
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
alter table public.marketing_spend enable row level security;
create index if not exists marketing_spend_date on public.marketing_spend (spend_date desc);

-- 6. Billing (RevenueCat) ------------------------------------------------------------
create table if not exists public.revenuecat_events (
  id            text primary key check (char_length(id) <= 200),
  type          text not null,
  app_user_id   text,
  user_id       uuid references public.profiles (id) on delete set null,
  matched       boolean not null default false,
  environment   text,
  payload       jsonb not null,
  event_at      timestamptz,
  received_at   timestamptz not null default now(),
  processed_at  timestamptz,
  error         text
);
alter table public.revenuecat_events enable row level security;
create index if not exists revenuecat_events_received on public.revenuecat_events (received_at desc);
create index if not exists revenuecat_events_user on public.revenuecat_events (user_id, event_at desc);
create index if not exists revenuecat_events_unmatched on public.revenuecat_events (received_at desc) where not matched;

create table if not exists public.subscriptions (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid not null references public.profiles (id) on delete cascade,
  store                    text not null check (store in ('app_store', 'play_store', 'stripe', 'promotional', 'amazon', 'mac_app_store', 'other')),
  original_transaction_id  text not null,
  product_id               text not null,
  entitlement              text,
  period_type              text not null default 'normal' check (period_type in ('normal', 'trial', 'intro', 'prepaid')),
  status                   text not null check (status in ('trialing', 'active', 'in_grace', 'billing_issue', 'cancelled_pending', 'expired', 'refunded', 'paused')),
  billing_period           text check (billing_period in ('monthly', 'annual', 'weekly', 'lifetime', 'other')),
  price_usd                numeric(12, 4),
  price_local              numeric(14, 4),
  currency                 text,
  environment              text not null default 'PRODUCTION',
  purchased_at             timestamptz,
  first_paid_at            timestamptz,
  current_period_end       timestamptz,
  will_renew               boolean not null default true,
  cancelled_at             timestamptz,
  cancel_reason            text,
  billing_issue_at         timestamptz,
  expired_at               timestamptz,
  refunded_at              timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (store, original_transaction_id)
);
alter table public.subscriptions enable row level security;
create index if not exists subscriptions_user on public.subscriptions (user_id, updated_at desc);
create index if not exists subscriptions_status on public.subscriptions (status);
drop trigger if exists subscriptions_updated_at on public.subscriptions;
create trigger subscriptions_updated_at before update on public.subscriptions
  for each row execute function public.set_updated_at();

create table if not exists public.revenue_transactions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid references public.profiles (id) on delete set null,
  subscription_id  uuid references public.subscriptions (id) on delete set null,
  rc_event_id      text unique,
  store            text,
  product_id       text,
  billing_period   text,
  period_type      text,
  gross_usd        numeric(12, 4) not null,
  store_fee_usd    numeric(12, 4) not null default 0,
  net_usd          numeric(12, 4) not null,
  is_refund        boolean not null default false,
  environment      text not null default 'PRODUCTION',
  occurred_at      timestamptz not null,
  created_at       timestamptz not null default now()
);
alter table public.revenue_transactions enable row level security;
create index if not exists revenue_tx_time on public.revenue_transactions (occurred_at desc);
create index if not exists revenue_tx_user on public.revenue_transactions (user_id, occurred_at desc);

-- 7. Messaging (email via Resend, push via web push) ---------------------------------
create table if not exists public.email_templates (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 120),
  category    text not null default 'marketing' check (category in ('marketing', 'transactional')),
  subject     text not null check (char_length(subject) between 1 and 200),
  preheader   text check (preheader is null or char_length(preheader) <= 200),
  blocks      jsonb not null default '[]'::jsonb,
  archived    boolean not null default false,
  seed_key    text unique,
  created_by  uuid references public.profiles (id) on delete set null,
  updated_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.email_templates enable row level security;
drop trigger if exists email_templates_updated_at on public.email_templates;
create trigger email_templates_updated_at before update on public.email_templates
  for each row execute function public.set_updated_at();

create table if not exists public.email_preferences (
  user_id           uuid primary key references public.profiles (id) on delete cascade,
  marketing_opt_in  boolean not null default true,
  source            text check (source is null or char_length(source) <= 50),
  updated_at        timestamptz not null default now()
);
alter table public.email_preferences enable row level security;

create table if not exists public.email_suppressions (
  email       text primary key check (email = lower(email) and char_length(email) <= 320),
  user_id     uuid references public.profiles (id) on delete set null,
  reason      text not null check (reason in ('bounce', 'complaint', 'manual')),
  detail      text check (detail is null or char_length(detail) <= 500),
  created_at  timestamptz not null default now()
);
alter table public.email_suppressions enable row level security;

-- 8. Automations ---------------------------------------------------------------------
create table if not exists public.automation_flows (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null check (char_length(name) between 1 and 120),
  description           text check (description is null or char_length(description) <= 1000),
  status                text not null default 'draft' check (status in ('draft', 'active', 'paused', 'archived')),
  graph                 jsonb not null default '{"nodes":[],"edges":[]}'::jsonb,
  settings              jsonb not null default '{}'::jsonb,
  published_version_id  uuid,
  seed_key              text unique,
  created_by            uuid references public.profiles (id) on delete set null,
  updated_by            uuid references public.profiles (id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
alter table public.automation_flows enable row level security;
drop trigger if exists automation_flows_updated_at on public.automation_flows;
create trigger automation_flows_updated_at before update on public.automation_flows
  for each row execute function public.set_updated_at();

create table if not exists public.automation_flow_versions (
  id            uuid primary key default gen_random_uuid(),
  flow_id       uuid not null references public.automation_flows (id) on delete cascade,
  version       integer not null,
  graph         jsonb not null,
  settings      jsonb not null,
  published_by  uuid references public.profiles (id) on delete set null,
  published_at  timestamptz not null default now(),
  unique (flow_id, version)
);
alter table public.automation_flow_versions enable row level security;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'automation_flows_published_version_fk') then
    alter table public.automation_flows add constraint automation_flows_published_version_fk
      foreign key (published_version_id) references public.automation_flow_versions (id) on delete set null;
  end if;
end $$;

create table if not exists public.automation_enrollments (
  id            uuid primary key default gen_random_uuid(),
  flow_id       uuid not null references public.automation_flows (id) on delete cascade,
  version_id    uuid not null references public.automation_flow_versions (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  status        text not null default 'active' check (status in ('active', 'completed', 'exited', 'goal_met', 'failed')),
  current_node  text,
  next_run_at   timestamptz,
  waiting_for   jsonb,
  context       jsonb not null default '{}'::jsonb,
  path          text[] not null default '{}',
  entered_at    timestamptz not null default now(),
  completed_at  timestamptz,
  exit_reason   text,
  trigger_event_id bigint,
  updated_at    timestamptz not null default now()
);
alter table public.automation_enrollments enable row level security;
create unique index if not exists automation_enrollments_one_active on public.automation_enrollments (flow_id, user_id) where status = 'active';
create index if not exists automation_enrollments_due on public.automation_enrollments (next_run_at) where status = 'active';
create index if not exists automation_enrollments_user on public.automation_enrollments (user_id, entered_at desc);
create index if not exists automation_enrollments_flow on public.automation_enrollments (flow_id, status);
drop trigger if exists automation_enrollments_updated_at on public.automation_enrollments;
create trigger automation_enrollments_updated_at before update on public.automation_enrollments
  for each row execute function public.set_updated_at();

create table if not exists public.automation_step_runs (
  id             bigint generated always as identity primary key,
  enrollment_id  uuid not null references public.automation_enrollments (id) on delete cascade,
  flow_id        uuid not null references public.automation_flows (id) on delete cascade,
  node_id        text not null,
  attempt        integer not null default 1,
  outcome        text not null check (char_length(outcome) <= 50),
  branch         text,
  detail         jsonb,
  created_at     timestamptz not null default now(),
  unique (enrollment_id, node_id, attempt)
);
alter table public.automation_step_runs enable row level security;
create index if not exists automation_step_runs_flow on public.automation_step_runs (flow_id, node_id);

create table if not exists public.broadcasts (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (char_length(name) between 1 and 120),
  channel           text not null check (channel in ('email', 'push')),
  segment_id        uuid,
  template_id       uuid references public.email_templates (id) on delete set null,
  push              jsonb,
  category          text not null default 'marketing' check (category in ('marketing', 'transactional')),
  apply_caps        boolean not null default true,
  status            text not null default 'draft' check (status in ('draft', 'scheduled', 'sending', 'sent', 'cancelled', 'failed')),
  scheduled_at      timestamptz,
  started_at        timestamptz,
  sent_at           timestamptz,
  recipients_count  integer,
  excluded_count    integer,
  sent_count        integer not null default 0,
  cursor            uuid,
  created_by        uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
alter table public.broadcasts enable row level security;
drop trigger if exists broadcasts_updated_at on public.broadcasts;
create trigger broadcasts_updated_at before update on public.broadcasts
  for each row execute function public.set_updated_at();

create table if not exists public.message_log (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid references public.profiles (id) on delete set null,
  to_email        text,
  channel         text not null check (channel in ('email', 'push')),
  category        text not null default 'marketing' check (category in ('marketing', 'transactional', 'test', 'admin')),
  flow_id         uuid references public.automation_flows (id) on delete set null,
  version_id      uuid references public.automation_flow_versions (id) on delete set null,
  enrollment_id   uuid references public.automation_enrollments (id) on delete set null,
  node_id         text,
  broadcast_id    uuid references public.broadcasts (id) on delete set null,
  template_id     uuid references public.email_templates (id) on delete set null,
  subject         text,
  provider_id     text,
  idempotency_key text unique,
  status          text not null default 'queued' check (status in ('queued', 'sent', 'delivered', 'opened', 'clicked', 'bounced', 'complained', 'failed', 'skipped')),
  skip_reason     text,
  error           text,
  created_at      timestamptz not null default now(),
  sent_at         timestamptz,
  delivered_at    timestamptz,
  opened_at       timestamptz,
  clicked_at      timestamptz,
  bounced_at      timestamptz,
  complained_at   timestamptz,
  unsubscribed_at timestamptz
);
alter table public.message_log enable row level security;
create index if not exists message_log_user on public.message_log (user_id, created_at desc);
create index if not exists message_log_provider on public.message_log (provider_id) where provider_id is not null;
create index if not exists message_log_flow on public.message_log (flow_id, node_id);
create index if not exists message_log_broadcast on public.message_log (broadcast_id);
create index if not exists message_log_created on public.message_log (created_at desc);

-- 9. Saved segments ------------------------------------------------------------------
create table if not exists public.saved_segments (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(name) between 1 and 120),
  description  text check (description is null or char_length(description) <= 500),
  rules        jsonb not null,
  seed_key     text unique,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
alter table public.saved_segments enable row level security;
drop trigger if exists saved_segments_updated_at on public.saved_segments;
create trigger saved_segments_updated_at before update on public.saved_segments
  for each row execute function public.set_updated_at();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'broadcasts_segment_fk') then
    alter table public.broadcasts add constraint broadcasts_segment_fk foreign key (segment_id) references public.saved_segments (id) on delete set null;
  end if;
end $$;

-- 10. Admin digests + alerts ---------------------------------------------------------
create table if not exists public.admin_notification_settings (
  user_id           uuid primary key references public.profiles (id) on delete cascade,
  digest_frequency  text not null default 'monthly' check (digest_frequency in ('off', 'daily', 'weekly', 'monthly')),
  digest_channel    text not null default 'email' check (digest_channel in ('email', 'push', 'both')),
  send_hour         smallint not null default 8 check (send_hour between 0 and 23),
  weekly_day        smallint not null default 1 check (weekly_day between 0 and 6),
  alerts            jsonb not null default '{"ai_budget":false,"error_spike":false,"refund_spike":false,"webhook_failures":false,"new_paid":false}'::jsonb,
  last_digest_at    timestamptz,
  last_alerts       jsonb not null default '{}'::jsonb,
  updated_at        timestamptz not null default now()
);
alter table public.admin_notification_settings enable row level security;

-- 11. User facts ---------------------------------------------------------------------
-- One row per user, used by segments, automations and the users list. Aggregates
-- only. ops_compute_user_facts(null) = everyone; (uuid) = one user, fresh.
drop materialized view if exists public.user_facts cascade;
drop function if exists public.ops_compute_user_facts(uuid);
create function public.ops_compute_user_facts(p_user uuid default null)
returns table (
  user_id uuid, email text, display_name text, created_at timestamptz, timezone text, role text, status text,
  plan text, trial_scan_limit integer, scans_used integer, scans_remaining integer, onboarding_completed boolean,
  last_active_at timestamptz, days_since_signup integer, days_since_last_active integer,
  meals_logged_total integer, meals_logged_7d integer,
  subscription_status text, subscription_product text, billing_period text, store text,
  mrr_usd numeric, ltv_usd numeric, first_paid_at timestamptz, cancelled_at timestamptz,
  push_enabled boolean, email_marketing_opt_in boolean, email_suppressed boolean,
  attribution_source text, attribution_medium text, attribution_campaign text, landing_page text,
  ai_cost_usd_total numeric
)
language sql stable security definer set search_path = public as $$
  with p as (
    select * from public.profiles where p_user is null or id = p_user
  ),
  scans as (
    select l.user_id, count(*)::int as n
    from public.ai_usage_logs l
    where l.feature in ('photo', 'label', 'text') and l.status in ('success', 'pending')
      and (p_user is null or l.user_id = p_user)
    group by l.user_id
  ),
  cost as (
    select l.user_id, sum(l.estimated_cost_usd) as usd
    from public.ai_usage_logs l
    where l.status in ('success', 'error') and (p_user is null or l.user_id = p_user)
    group by l.user_id
  ),
  meals as (
    select f.user_id, count(*)::int as total,
           count(*) filter (where f.created_at > now() - interval '7 days')::int as last7,
           max(f.created_at) as last_at
    from public.food_entries f
    where f.deleted_at is null and (p_user is null or f.user_id = p_user)
    group by f.user_id
  ),
  act as (
    select e.user_id, max(e.occurred_at) as last_at
    from public.events e
    where e.name in ('app_opened', 'scan_completed', 'meal_logged') and (p_user is null or e.user_id = p_user)
    group by e.user_id
  ),
  sub as (
    select distinct on (s.user_id) s.*
    from public.subscriptions s
    where (p_user is null or s.user_id = p_user) and s.environment = 'PRODUCTION'
    order by s.user_id,
      (s.status in ('active', 'trialing', 'in_grace', 'billing_issue', 'cancelled_pending')) desc,
      s.updated_at desc
  ),
  ltv as (
    select t.user_id, sum(t.net_usd) as usd, min(t.occurred_at) filter (where not t.is_refund) as first_paid
    from public.revenue_transactions t
    where t.environment = 'PRODUCTION' and (p_user is null or t.user_id = p_user)
    group by t.user_id
  ),
  push as (
    select distinct ps.user_id from public.push_subscriptions ps
    where p_user is null or ps.user_id = p_user
  )
  select
    p.id, p.email, p.display_name, p.created_at, p.timezone, p.role, p.status,
    p.plan, p.trial_scan_limit,
    coalesce(scans.n, 0),
    case when p.plan = 'trial' then greatest(p.trial_scan_limit - coalesce(scans.n, 0), 0) else null end,
    p.onboarding_completed,
    nullif(greatest(coalesce(act.last_at, 'epoch'::timestamptz), coalesce(meals.last_at, 'epoch'::timestamptz)), 'epoch'::timestamptz),
    (extract(epoch from now() - p.created_at) / 86400)::int,
    case when act.last_at is null and meals.last_at is null then null
         else (extract(epoch from now() - greatest(coalesce(act.last_at, 'epoch'::timestamptz), coalesce(meals.last_at, 'epoch'::timestamptz))) / 86400)::int end,
    coalesce(meals.total, 0), coalesce(meals.last7, 0),
    sub.status, sub.product_id, sub.billing_period, sub.store,
    case when sub.status in ('active', 'in_grace', 'billing_issue', 'cancelled_pending') and sub.period_type <> 'trial' and sub.price_usd is not null then
      round(case sub.billing_period when 'annual' then sub.price_usd / 12 when 'weekly' then sub.price_usd * 52 / 12 when 'monthly' then sub.price_usd else 0 end, 4)
    else 0 end,
    coalesce(ltv.usd, 0),
    coalesce(sub.first_paid_at, ltv.first_paid),
    sub.cancelled_at,
    (push.user_id is not null),
    coalesce(ep.marketing_opt_in, true),
    exists (select 1 from public.email_suppressions es where es.email = p.email),
    coalesce(ua.utm_source, case when ua.referrer_host is not null then ua.referrer_host end, case when ua.user_id is not null then 'direct' end),
    ua.utm_medium, ua.utm_campaign, ua.landing_path,
    coalesce(cost.usd, 0)
  from p
  left join scans on scans.user_id = p.id
  left join cost on cost.user_id = p.id
  left join meals on meals.user_id = p.id
  left join act on act.user_id = p.id
  left join sub on sub.user_id = p.id
  left join ltv on ltv.user_id = p.id
  left join push on push.user_id = p.id
  left join public.email_preferences ep on ep.user_id = p.id
  left join public.user_attribution ua on ua.user_id = p.id
$$;

create materialized view public.user_facts as select * from public.ops_compute_user_facts(null);
create unique index if not exists user_facts_pk on public.user_facts (user_id);
create index if not exists user_facts_plan on public.user_facts (plan);

create or replace function public.ops_refresh_user_facts()
returns void language plpgsql security definer set search_path = public as $$
begin
  refresh materialized view concurrently public.user_facts;
  insert into public.ops_state (key, value, updated_at) values ('user_facts_refreshed', jsonb_build_object('at', now()), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

create or replace function public.user_facts_for(p_user uuid)
returns setof public.user_facts language sql stable security definer set search_path = public as $$
  select * from public.ops_compute_user_facts(p_user)
$$;

-- 12. Condition grammar -> SQL (segments) --------------------------------------------
-- Rules JSON (see src/lib/ops/conditions.ts):
--   group:     {"type":"group","op":"and"|"or","conditions":[...]}
--   fact:      {"type":"fact","field":"<whitelisted column>","operator":"eq|neq|gt|gte|lt|lte|between|in|not_in|is_set|is_not_set|contains","value":...}
--   event:     {"type":"event","event":"<name>","operator":"did|did_not|count_gte|count_lte","within_days":N,"count":N}
--   segment:   {"type":"segment","segment_id":"<uuid>","negate":bool}
-- Fields are whitelisted and typed; values are quoted with %L, numbers cast. No
-- user text is ever concatenated into SQL unquoted.
create or replace function public.ops_fact_type(p_field text)
returns text language sql immutable as $$
  select case p_field
    when 'email' then 'text' when 'display_name' then 'text' when 'timezone' then 'text' when 'role' then 'text'
    when 'status' then 'text' when 'plan' then 'text' when 'subscription_status' then 'text'
    when 'subscription_product' then 'text' when 'billing_period' then 'text' when 'store' then 'text'
    when 'attribution_source' then 'text' when 'attribution_medium' then 'text'
    when 'attribution_campaign' then 'text' when 'landing_page' then 'text'
    when 'trial_scan_limit' then 'number' when 'scans_used' then 'number' when 'scans_remaining' then 'number'
    when 'days_since_signup' then 'number' when 'days_since_last_active' then 'number'
    when 'meals_logged_total' then 'number' when 'meals_logged_7d' then 'number'
    when 'mrr_usd' then 'number' when 'ltv_usd' then 'number' when 'ai_cost_usd_total' then 'number'
    when 'onboarding_completed' then 'bool' when 'push_enabled' then 'bool'
    when 'email_marketing_opt_in' then 'bool' when 'email_suppressed' then 'bool'
    when 'created_at' then 'time' when 'last_active_at' then 'time' when 'first_paid_at' then 'time' when 'cancelled_at' then 'time'
    else null end
$$;

create or replace function public.ops_lit(p_type text, p_value jsonb)
returns text language plpgsql immutable as $$
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    raise exception 'Missing value' using errcode = '22023';
  end if;
  case p_type
    when 'number' then return format('%L::numeric', (p_value #>> '{}')::numeric);
    when 'bool' then return format('%L::boolean', (p_value #>> '{}')::boolean);
    when 'time' then return format('%L::timestamptz', (p_value #>> '{}')::timestamptz);
    else return format('%L', p_value #>> '{}');
  end case;
end $$;

create or replace function public.ops_rule_sql(p_rule jsonb, p_depth integer default 0)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  v_type text := p_rule ->> 'type';
  v_parts text[] := '{}';
  v_child jsonb;
  v_field text;
  v_ftype text;
  v_op text;
  v_col text;
  v_days integer;
  v_count integer;
  v_event text;
  v_seg jsonb;
  v_sql text;
  v_list text;
begin
  if p_depth > 6 then raise exception 'Rules are nested too deeply' using errcode = '22023'; end if;
  if v_type = 'group' then
    for v_child in select * from jsonb_array_elements(coalesce(p_rule -> 'conditions', '[]'::jsonb)) loop
      v_parts := v_parts || public.ops_rule_sql(v_child, p_depth + 1);
    end loop;
    if coalesce(array_length(v_parts, 1), 0) = 0 then return 'true'; end if;
    return '(' || array_to_string(v_parts, case when p_rule ->> 'op' = 'or' then ' or ' else ' and ' end) || ')';
  elsif v_type = 'fact' then
    v_field := p_rule ->> 'field';
    v_ftype := public.ops_fact_type(v_field);
    if v_ftype is null then raise exception 'Unknown field %', v_field using errcode = '22023'; end if;
    v_col := format('f.%I', v_field);
    v_op := p_rule ->> 'operator';
    case v_op
      when 'eq' then return format('%s = %s', v_col, public.ops_lit(v_ftype, p_rule -> 'value'));
      when 'neq' then return format('%s is distinct from %s', v_col, public.ops_lit(v_ftype, p_rule -> 'value'));
      when 'gt' then return format('%s > %s', v_col, public.ops_lit(v_ftype, p_rule -> 'value'));
      when 'gte' then return format('%s >= %s', v_col, public.ops_lit(v_ftype, p_rule -> 'value'));
      when 'lt' then return format('%s < %s', v_col, public.ops_lit(v_ftype, p_rule -> 'value'));
      when 'lte' then return format('%s <= %s', v_col, public.ops_lit(v_ftype, p_rule -> 'value'));
      when 'between' then
        return format('%s between %s and %s', v_col, public.ops_lit(v_ftype, p_rule -> 'value' -> 0), public.ops_lit(v_ftype, p_rule -> 'value' -> 1));
      when 'in', 'not_in' then
        select string_agg(public.ops_lit(v_ftype, x), ', ') into v_list from jsonb_array_elements(coalesce(p_rule -> 'value', '[]'::jsonb)) x;
        if v_list is null then return case when v_op = 'in' then 'false' else 'true' end; end if;
        return format('%s %s (%s)', v_col, case when v_op = 'in' then 'in' else 'not in' end, v_list);
      when 'is_set' then return format('%s is not null', v_col);
      when 'is_not_set' then return format('%s is null', v_col);
      when 'contains' then
        if v_ftype <> 'text' then raise exception 'contains needs a text field' using errcode = '22023'; end if;
        return format('%s ilike %L', v_col, '%' || replace(replace(replace(p_rule ->> 'value', '\', '\\'), '%', '\%'), '_', '\_') || '%');
      else raise exception 'Unknown operator %', v_op using errcode = '22023';
    end case;
  elsif v_type = 'event' then
    v_event := p_rule ->> 'event';
    if v_event is null or v_event !~ '^[a-z][a-z0-9_]{1,59}$' then raise exception 'Invalid event name' using errcode = '22023'; end if;
    v_days := nullif(p_rule ->> 'within_days', '')::integer;
    v_count := coalesce(nullif(p_rule ->> 'count', '')::integer, 1);
    v_sql := format('select count(*) from public.events e where e.user_id = f.user_id and e.name = %L', v_event);
    if v_days is not null then v_sql := v_sql || format(' and e.occurred_at > now() - make_interval(days => %s)', v_days); end if;
    case p_rule ->> 'operator'
      when 'did' then return format('exists (%s)', replace(v_sql, 'select count(*)', 'select 1'));
      when 'did_not' then return format('not exists (%s)', replace(v_sql, 'select count(*)', 'select 1'));
      when 'count_gte' then return format('(%s) >= %s', v_sql, v_count);
      when 'count_lte' then return format('(%s) <= %s', v_sql, v_count);
      else raise exception 'Unknown event operator' using errcode = '22023';
    end case;
  elsif v_type = 'segment' then
    select rules into v_seg from public.saved_segments where id = (p_rule ->> 'segment_id')::uuid;
    if v_seg is null then raise exception 'Segment not found' using errcode = '22023'; end if;
    v_sql := public.ops_rule_sql(v_seg, p_depth + 1);
    return case when coalesce((p_rule ->> 'negate')::boolean, false) then format('not %s', v_sql) else v_sql end;
  elsif v_type in ('message', 'enrollment_event') then
    -- Automation-only conditions; never part of a segment.
    raise exception 'This condition only works inside an automation' using errcode = '22023';
  end if;
  raise exception 'Unknown rule type %', v_type using errcode = '22023';
end $$;

create or replace function public.ops_segment_count(p_rules jsonb)
returns bigint language plpgsql stable security definer set search_path = public as $$
declare v bigint;
begin
  execute format('select count(*) from public.user_facts f where %s', public.ops_rule_sql(p_rules)) into v;
  return v;
end $$;

create or replace function public.ops_segment_members(p_rules jsonb, p_limit integer default 50, p_offset integer default 0)
returns setof public.user_facts language plpgsql stable security definer set search_path = public as $$
begin
  return query execute format(
    'select f.* from public.user_facts f where %s order by f.created_at desc limit %s offset %s',
    public.ops_rule_sql(p_rules), least(greatest(coalesce(p_limit, 50), 1), 5000), greatest(coalesce(p_offset, 0), 0));
end $$;

-- Paged member ids after a cursor (stable order by user_id) for broadcasts/automations.
create or replace function public.ops_segment_member_ids(p_rules jsonb, p_after uuid default null, p_limit integer default 500)
returns table (user_id uuid) language plpgsql stable security definer set search_path = public as $$
begin
  return query execute format(
    'select f.user_id from public.user_facts f where %s and (%L::uuid is null or f.user_id > %L::uuid) order by f.user_id limit %s',
    public.ops_rule_sql(p_rules), p_after, p_after, least(greatest(coalesce(p_limit, 500), 1), 5000));
end $$;

-- Does one user (fresh facts) match? Used for automation audience filters.
create or replace function public.ops_user_matches(p_user uuid, p_rules jsonb)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v boolean;
begin
  execute format('select exists (select 1 from public.ops_compute_user_facts(%L::uuid) f where %s)', p_user, public.ops_rule_sql(p_rules)) into v;
  return v;
end $$;

-- 13. Engine helpers -----------------------------------------------------------------
-- Claim due enrollments without double-processing across concurrent runs.
create or replace function public.ops_claim_due_enrollments(p_limit integer default 100, p_lease_seconds integer default 120)
returns setof public.automation_enrollments language plpgsql security definer set search_path = public as $$
begin
  return query
  with due as (
    select id from public.automation_enrollments
    where status = 'active' and next_run_at is not null and next_run_at <= now()
    order by next_run_at
    limit least(greatest(p_limit, 1), 1000)
    for update skip locked
  )
  update public.automation_enrollments e
  set next_run_at = now() + make_interval(secs => p_lease_seconds)
  from due where e.id = due.id
  returning e.*;
end $$;

-- 14. Lock down: service role only ---------------------------------------------------
revoke all on public.user_facts from public, anon, authenticated;
grant select on public.user_facts to service_role;
do $$
declare f text;
begin
  foreach f in array array[
    'public.ops_compute_user_facts(uuid)', 'public.ops_refresh_user_facts()', 'public.user_facts_for(uuid)',
    'public.ops_rule_sql(jsonb, integer)', 'public.ops_segment_count(jsonb)', 'public.ops_segment_members(jsonb, integer, integer)',
    'public.ops_segment_member_ids(jsonb, uuid, integer)', 'public.ops_user_matches(uuid, jsonb)',
    'public.ops_claim_due_enrollments(integer, integer)', 'public.ops_lit(text, jsonb)', 'public.ops_fact_type(text)',
    'public.ops_profile_signed_up()', 'public.ops_profile_onboarded()', 'public.ops_food_entry_logged()',
    'public.ops_push_subscription_changed()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
