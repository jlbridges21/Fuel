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


-- =============================================================================
-- ops_analytics.sql
-- =============================================================================
-- =============================================================================
-- Point & Eat admin platform: analytics aggregation (Overview, Funnel, Retention,
-- Unit economics, Attribution). Run AFTER 20261214000001_admin_platform.sql.
--
-- Every function returns counts, sums, medians and timestamps only — never what
-- anyone ate, weighed or photographed. Meals are only ever count(*)-ed here.
-- All functions are security definer and executable by service_role only.
-- "Users" means profiles.role = 'user' (staff and owners are left out).
-- Revenue: revenue_transactions / subscriptions with environment = 'PRODUCTION'.
-- Idempotent: safe to run more than once.
-- =============================================================================

create index if not exists ops_profiles_created on public.profiles (created_at);
create index if not exists ops_ai_usage_user_feature on public.ai_usage_logs (user_id, feature, created_at);
create index if not exists ops_subscriptions_user_paid on public.subscriptions (user_id, first_paid_at);

-- Channel name for a user's first-touch attribution (matches marketing_spend.channel, lower-cased).
create or replace function public.ops_attr_source(p_utm text, p_install text, p_ref_host text, p_has_row boolean)
returns text language sql immutable as $$
  select case when not coalesce(p_has_row, false) then 'unattributed'
    else coalesce(nullif(lower(btrim(p_utm)), ''), nullif(lower(btrim(p_install)), ''), nullif(lower(btrim(p_ref_host)), ''), 'direct') end
$$;

-- First time each user paid: first production revenue row, first_paid_at on a
-- subscription, or a trial_converted / subscription_started event.
create or replace function public.ops_first_paid()
returns table (user_id uuid, paid_at timestamptz)
language sql stable security definer set search_path = public as $$
  select x.user_id, min(x.at) from (
    select t.user_id, t.occurred_at as at from public.revenue_transactions t
      where t.environment = 'PRODUCTION' and not t.is_refund and t.gross_usd > 0 and t.user_id is not null
    union all
    select s.user_id, s.first_paid_at from public.subscriptions s
      where s.environment = 'PRODUCTION' and s.first_paid_at is not null
    union all
    select e.user_id, e.occurred_at from public.events e
      where e.name in ('trial_converted', 'subscription_started') and e.user_id is not null
        and coalesce(upper(e.props ->> 'environment'), 'PRODUCTION') <> 'SANDBOX'
  ) x
  group by x.user_id
$$;

-- Monthly recurring revenue per paying user at a moment. At "now" this uses the
-- live status (active / in_grace / billing_issue / cancelled_pending); for a past
-- moment it reconstructs from first_paid_at / expired_at / refunded_at.
-- MRR = monthly price, annual / 12, weekly * 52 / 12. Store trials don't count.
create or replace function public.ops_mrr_by_user(p_at timestamptz default now())
returns table (user_id uuid, mrr_usd numeric)
language sql stable security definer set search_path = public as $$
  select s.user_id,
    sum(coalesce(case s.billing_period when 'annual' then s.price_usd / 12 when 'weekly' then s.price_usd * 52 / 12
                 when 'monthly' then s.price_usd else 0 end, 0))
  from public.subscriptions s
  join public.profiles p on p.id = s.user_id and p.role = 'user'
  where s.environment = 'PRODUCTION' and s.period_type <> 'trial'
    and case when p_at >= now() - interval '5 minutes'
      then s.status in ('active', 'in_grace', 'billing_issue', 'cancelled_pending')
      else coalesce(s.first_paid_at, s.purchased_at) <= p_at
        and coalesce(s.refunded_at, s.expired_at, 'infinity'::timestamptz) > p_at
        and (s.status not in ('expired', 'refunded', 'trialing') or coalesce(s.refunded_at, s.expired_at) is not null)
    end
  group by s.user_id
$$;

create or replace function public.ops_subscribers_at(p_at timestamptz default now())
returns table (subscribers bigint, mrr_usd numeric)
language sql stable security definer set search_path = public as $$
  select count(*), coalesce(round(sum(m.mrr_usd), 2), 0) from public.ops_mrr_by_user(p_at) m
$$;

-- Activity rows for app users. p_basis: 'any' (app_opened, meal_logged or a scan),
-- 'app_opened', or 'scan_completed' (successful photo/label/text scans).
create or replace function public.ops_activity(p_start timestamptz, p_end timestamptz, p_basis text default 'any')
returns table (user_id uuid, at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.user_id, a.at from (
    select e.user_id, e.occurred_at as at from public.events e
    where e.user_id is not null and e.occurred_at >= p_start and e.occurred_at < p_end
      and ((p_basis = 'any' and e.name in ('app_opened', 'meal_logged', 'scan_completed'))
        or (p_basis = 'app_opened' and e.name = 'app_opened')
        or (p_basis = 'scan_completed' and e.name = 'scan_completed'))
    union all
    select l.user_id, l.created_at from public.ai_usage_logs l
    where p_basis in ('any', 'scan_completed') and l.user_id is not null
      and l.feature in ('photo', 'label', 'text') and l.status = 'success'
      and l.created_at >= p_start and l.created_at < p_end
  ) a
  join public.profiles p on p.id = a.user_id and p.role = 'user'
$$;

-- Overview KPIs for one period [p_start, p_end). Called for the current and the
-- previous period. Point-in-time values (subscribers, MRR, DAU/WAU/MAU) are as of
-- least(p_end, now()).
create or replace function public.ops_kpis(p_start timestamptz, p_end timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_at timestamptz := least(p_end, now());
  r jsonb;
  v_subs bigint; v_mrr numeric; v_subs_start bigint;
begin
  select s.subscribers, s.mrr_usd into v_subs, v_mrr from public.ops_subscribers_at(v_at) s;
  select s.subscribers into v_subs_start from public.ops_subscribers_at(p_start) s;

  with u as (select id, created_at from public.profiles where role = 'user'),
       fp as (select * from public.ops_first_paid())
  select jsonb_build_object(
    'total_users', (select count(*) from u where u.created_at < p_end),
    'new_signups', (select count(*) from u where u.created_at >= p_start and u.created_at < p_end),
    'cohort_converted', (select count(*) from u join fp on fp.user_id = u.id where u.created_at >= p_start and u.created_at < p_end),
    'paid_conversions', (select count(*) from fp join u on u.id = fp.user_id where fp.paid_at >= p_start and fp.paid_at < p_end),
    'paying_subscribers', v_subs,
    'subscribers_at_start', coalesce(v_subs_start, 0),
    'mrr_usd', v_mrr,
    'gross_revenue_usd', (select coalesce(sum(case when t.is_refund then -abs(t.gross_usd) else t.gross_usd end), 0)
       from public.revenue_transactions t where t.environment = 'PRODUCTION' and t.occurred_at >= p_start and t.occurred_at < p_end),
    'net_revenue_usd', (select coalesce(sum(case when t.is_refund then -abs(t.net_usd) else t.net_usd end), 0)
       from public.revenue_transactions t where t.environment = 'PRODUCTION' and t.occurred_at >= p_start and t.occurred_at < p_end),
    'churned_subscribers', (select count(distinct s.user_id) from public.subscriptions s
       where s.environment = 'PRODUCTION' and s.period_type <> 'trial' and s.first_paid_at is not null
         and coalesce(s.refunded_at, s.expired_at) >= p_start and coalesce(s.refunded_at, s.expired_at) < p_end),
    'cancellations', (select count(*) from public.subscriptions s
       where s.environment = 'PRODUCTION' and s.cancelled_at >= p_start and s.cancelled_at < p_end),
    'dau', (select count(distinct a.user_id) from public.ops_activity(v_at - interval '1 day', v_at, 'any') a),
    'wau', (select count(distinct a.user_id) from public.ops_activity(v_at - interval '7 days', v_at, 'any') a),
    'mau', (select count(distinct a.user_id) from public.ops_activity(v_at - interval '30 days', v_at, 'any') a),
    'scans', (select count(*) from public.ai_usage_logs l
       where l.feature in ('photo', 'label', 'text') and l.status = 'success' and l.created_at >= p_start and l.created_at < p_end),
    'ai_spend_usd', (select coalesce(sum(l.estimated_cost_usd), 0) from public.ai_usage_logs l
       where l.status in ('success', 'error') and l.created_at >= p_start and l.created_at < p_end),
    'emails_sent', (select count(*) from public.message_log m
       where m.channel = 'email' and m.category not in ('test', 'admin') and m.sent_at >= p_start and m.sent_at < p_end
         and m.status not in ('queued', 'skipped', 'failed')),
    'emails_delivered', (select count(*) from public.message_log m
       where m.channel = 'email' and m.category not in ('test', 'admin') and m.sent_at >= p_start and m.sent_at < p_end
         and (m.delivered_at is not null or m.status in ('delivered', 'opened', 'clicked'))),
    'emails_opened', (select count(*) from public.message_log m
       where m.channel = 'email' and m.category not in ('test', 'admin') and m.sent_at >= p_start and m.sent_at < p_end
         and (m.opened_at is not null or m.status in ('opened', 'clicked'))),
    'top_sources', (select coalesce(jsonb_agg(jsonb_build_object('source', x.src, 'signups', x.n, 'paid', x.paid) order by x.n desc, x.src), '[]'::jsonb)
       from (select public.ops_attr_source(ua.utm_source, ua.install_source, ua.referrer_host, ua.user_id is not null) as src,
                    count(*) as n, count(fp.user_id) as paid
             from u left join public.user_attribution ua on ua.user_id = u.id
             left join fp on fp.user_id = u.id
             where u.created_at >= p_start and u.created_at < p_end
             group by 1 order by 2 desc, 1 limit 5) x)
  ) into r;
  return r;
end $$;

-- Point-in-time KPIs that have no "previous period".
create or replace function public.ops_kpis_now()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'active_trials', (select count(*) from public.profiles p
       where p.role = 'user' and p.plan = 'trial' and p.status = 'active'
         and p.trial_scan_limit > (select count(*) from public.ai_usage_logs l
           where l.user_id = p.id and l.feature in ('photo', 'label', 'text') and l.status in ('success', 'pending'))),
    'open_support_tickets', (select count(*) from public.support_messages m where m.status <> 'resolved'),
    'month_start', date_trunc('month', now() at time zone 'UTC') at time zone 'UTC',
    'ai_spend_mtd_usd', (select coalesce(sum(l.estimated_cost_usd), 0) from public.ai_usage_logs l
       where l.status in ('success', 'error') and l.created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'),
    'ai_budget_usd', (select case when jsonb_typeof(s.settings #> '{budget,monthlyUsd}') = 'number'
       then (s.settings #>> '{budget,monthlyUsd}')::numeric end from public.app_settings s where s.id = 1)
  )
$$;

-- Daily sign-ups vs first paid conversions (UTC days) for the Overview chart.
create or replace function public.ops_daily_series(p_start timestamptz, p_end timestamptz)
returns table (day date, signups bigint, conversions bigint, scans bigint, ai_spend_usd numeric)
language sql stable security definer set search_path = public as $$
  with d as (
    select gs::date as day
    from generate_series((p_start at time zone 'UTC')::date, ((p_end - interval '1 microsecond') at time zone 'UTC')::date, interval '1 day') gs
    limit 400
  ),
  s as (select (p.created_at at time zone 'UTC')::date as day, count(*) as n from public.profiles p
        where p.role = 'user' and p.created_at >= p_start and p.created_at < p_end group by 1),
  c as (select (fp.paid_at at time zone 'UTC')::date as day, count(*) as n from public.ops_first_paid() fp
        join public.profiles p on p.id = fp.user_id and p.role = 'user'
        where fp.paid_at >= p_start and fp.paid_at < p_end group by 1),
  sc as (select (l.created_at at time zone 'UTC')::date as day,
                count(*) filter (where l.feature in ('photo', 'label', 'text') and l.status = 'success') as n,
                coalesce(sum(l.estimated_cost_usd) filter (where l.status in ('success', 'error')), 0) as usd
         from public.ai_usage_logs l where l.created_at >= p_start and l.created_at < p_end group by 1)
  select d.day, coalesce(s.n, 0), coalesce(c.n, 0), coalesce(sc.n, 0), coalesce(sc.usd, 0)
  from d left join s using (day) left join c using (day) left join sc using (day)
  order by d.day
$$;

-- Funnel for users who signed up in [p_start, p_end), optionally one attribution
-- source and/or a saved segment's rules. Steps (in order):
--   install → signed_up → onboarding_completed → first_scan → fifth_scan →
--   paywall_viewed → trial_limit_reached → paid
-- reached = users in the cohort who ever reached the step (any order);
-- in_order = users who reached this step and every step from sign-up before it;
-- median_seconds = median time from the previous step (users with both, in order).
create or replace function public.ops_funnel(p_start timestamptz, p_end timestamptz, p_source text default null, p_segment_rules jsonb default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_seg text := 'true';
  v jsonb;
begin
  if p_segment_rules is not null and jsonb_typeof(p_segment_rules) = 'object' then
    v_seg := format('exists (select 1 from public.user_facts f where f.user_id = p.id and %s)', public.ops_rule_sql(p_segment_rules));
  end if;
  execute format($q$
    with cohort as (
      select p.id, p.created_at from public.profiles p
      left join public.user_attribution ua on ua.user_id = p.id
      where p.role = 'user' and p.created_at >= $1 and p.created_at < $2
        and ($3::text is null or public.ops_attr_source(ua.utm_source, ua.install_source, ua.referrer_host, ua.user_id is not null) = $3)
        and %s
    ),
    scans as (
      select l.user_id, l.created_at, row_number() over (partition by l.user_id order by l.created_at, l.id) as n
      from public.ai_usage_logs l join cohort c on c.id = l.user_id
      where l.feature in ('photo', 'label', 'text') and l.status = 'success'
    ),
    ev as (
      select e.user_id, e.name, min(e.occurred_at) as at from public.events e join cohort c on c.id = e.user_id
      where e.name in ('install', 'onboarding_completed', 'paywall_viewed', 'trial_limit_reached')
      group by 1, 2
    ),
    t as (
      select c.id,
        (select ev.at from ev where ev.user_id = c.id and ev.name = 'install') as t0,
        c.created_at as t1,
        (select ev.at from ev where ev.user_id = c.id and ev.name = 'onboarding_completed') as t2,
        (select s.created_at from scans s where s.user_id = c.id and s.n = 1) as t3,
        (select s.created_at from scans s where s.user_id = c.id and s.n = 5) as t4,
        (select ev.at from ev where ev.user_id = c.id and ev.name = 'paywall_viewed') as t5,
        (select ev.at from ev where ev.user_id = c.id and ev.name = 'trial_limit_reached') as t6,
        fp.paid_at as t7
      from cohort c left join public.ops_first_paid() fp on fp.user_id = c.id
    ),
    u as (
      select t.id, s.idx, s.key, s.at from t
      cross join lateral (values (0, 'install', t.t0), (1, 'signed_up', t.t1), (2, 'onboarding_completed', t.t2),
        (3, 'first_scan', t.t3), (4, 'fifth_scan', t.t4), (5, 'paywall_viewed', t.t5),
        (6, 'trial_limit_reached', t.t6), (7, 'paid', t.t7)) as s(idx, key, at)
    ),
    w as (
      select u.*, lag(u.at) over (partition by u.id order by u.idx) as prev_at,
        bool_and(u.at is not null) filter (where u.idx >= 1) over (partition by u.id order by u.idx) as chain
      from u
    ),
    agg as (
      select w.idx, w.key, count(w.at) as reached,
        case when w.idx = 0 then count(w.at) else count(*) filter (where w.chain) end as in_order,
        percentile_cont(0.5) within group (order by extract(epoch from w.at - w.prev_at))
          filter (where w.at is not null and w.prev_at is not null and w.at >= w.prev_at) as med
      from w group by w.idx, w.key
    )
    select jsonb_build_object(
      'cohort', (select count(*) from cohort),
      'install_tracked', exists (select 1 from public.events e where e.name = 'install'),
      'steps', coalesce((select jsonb_agg(jsonb_build_object('key', agg.key, 'reached', agg.reached, 'in_order', agg.in_order,
                 'median_seconds', round(agg.med::numeric)) order by agg.idx) from agg), '[]'::jsonb)
    )
  $q$, v_seg) into v using p_start, p_end, p_source;

  v := v || jsonb_build_object('sources', (
    select coalesce(jsonb_agg(jsonb_build_object('source', x.src, 'users', x.n) order by x.n desc, x.src), '[]'::jsonb)
    from (select public.ops_attr_source(ua.utm_source, ua.install_source, ua.referrer_host, ua.user_id is not null) as src, count(*) as n
          from public.profiles p left join public.user_attribution ua on ua.user_id = p.id
          where p.role = 'user' group by 1 order by 2 desc limit 50) x));
  return v;
end $$;

-- Weekly sign-up cohorts (UTC weeks, Monday start) for the last p_weeks weeks.
-- week_offset k = activity in [signup + 7k days, signup + 7(k+1) days) per user.
-- available = at least one member has reached week k; complete = every member has.
create or replace function public.ops_retention_cohorts(p_weeks integer default 12, p_basis text default 'app_opened')
returns table (cohort_week date, cohort_size bigint, week_offset integer, active_users bigint, available boolean, complete boolean)
language sql stable security definer set search_path = public as $$
  with params as (
    select (date_trunc('week', now() at time zone 'UTC') - make_interval(weeks => least(greatest(coalesce(p_weeks, 12), 1), 52) - 1)) at time zone 'UTC' as since
  ),
  c as (
    select p.id, p.created_at, (date_trunc('week', p.created_at at time zone 'UTC'))::date as wk
    from public.profiles p, params where p.role = 'user' and p.created_at >= params.since
  ),
  cw as (select wk, count(*) as size, min(created_at) as first_at, max(created_at) as last_at from c group by wk),
  act as (
    select distinct c.wk, c.id, floor(extract(epoch from a.at - c.created_at) / 604800)::int as k
    from public.ops_activity((select since from params), now(),
      case when p_basis = 'scan_completed' then 'scan_completed' else 'app_opened' end) a
    join c on c.id = a.user_id
    where a.at >= c.created_at and a.at < c.created_at + interval '13 weeks'
  ),
  cells as (select act.wk, act.k, count(distinct act.id) as n from act group by 1, 2)
  select cw.wk, cw.size, k.k, coalesce(cells.n, 0),
    cw.first_at + make_interval(weeks => k.k) <= now(),
    cw.last_at + make_interval(weeks => k.k + 1) <= now()
  from cw cross join generate_series(0, 12) as k(k)
  left join cells on cells.wk = cw.wk and cells.k = k.k
  order by cw.wk, k.k
$$;

-- D1 / D7 / D30 retention for users who signed up in [p_start, p_end): share of
-- eligible users (whose day N has fully passed) active on exactly day N.
create or replace function public.ops_retention_summary(p_start timestamptz, p_end timestamptz, p_basis text default 'app_opened')
returns jsonb language sql stable security definer set search_path = public as $$
  with c as (
    select p.id, p.created_at from public.profiles p
    where p.role = 'user' and p.created_at >= p_start and p.created_at < p_end
  ),
  a as (
    select distinct a.user_id, floor(extract(epoch from a.at - c.created_at) / 86400)::int as d
    from public.ops_activity(p_start, now(), case when p_basis = 'scan_completed' then 'scan_completed' else 'app_opened' end) a
    join c on c.id = a.user_id
    where a.at >= c.created_at and a.at < c.created_at + interval '31 days'
  ),
  n as (select unnest(array[1, 7, 30]) as d)
  select jsonb_build_object('cohort', (select count(*) from c), 'days', coalesce(jsonb_agg(jsonb_build_object(
    'day', n.d,
    'eligible', (select count(*) from c where c.created_at + make_interval(days => n.d + 1) <= now()),
    'retained', (select count(*) from c where c.created_at + make_interval(days => n.d + 1) <= now()
                   and exists (select 1 from a where a.user_id = c.id and a.d = n.d))
  ) order by n.d), '[]'::jsonb))
  from n
$$;

-- Daily DAU, trailing-7-day WAU, trailing-30-day MAU, scans, scanning users and
-- meals logged (count only) for [p_start, p_end), at most 366 days.
create or replace function public.ops_active_users(p_start timestamptz, p_end timestamptz)
returns table (day date, dau bigint, wau bigint, mau bigint, scans bigint, meals bigint)
language sql stable security definer set search_path = public as $$
  with d as (
    select gs::date as day
    from generate_series(greatest((p_start at time zone 'UTC')::date, ((p_end - interval '1 microsecond') at time zone 'UTC')::date - 365),
                         ((p_end - interval '1 microsecond') at time zone 'UTC')::date, interval '1 day') gs
  ),
  b as (select min(day) as lo, max(day) as hi from d),
  act as (
    select distinct a.user_id, (a.at at time zone 'UTC')::date as day
    from b, public.ops_activity(((b.lo - 29)::timestamp) at time zone 'UTC', ((b.hi + 1)::timestamp) at time zone 'UTC', 'any') a
  ),
  sc as (
    select (l.created_at at time zone 'UTC')::date as day, count(*) as n
    from b, public.ai_usage_logs l
    join public.profiles p on p.id = l.user_id and p.role = 'user'
    where l.feature in ('photo', 'label', 'text') and l.status = 'success'
      and l.created_at >= (b.lo::timestamp) at time zone 'UTC' and l.created_at < ((b.hi + 1)::timestamp) at time zone 'UTC'
    group by 1
  ),
  ml as (
    select (f.created_at at time zone 'UTC')::date as day, count(*) as n
    from b, public.food_entries f
    where f.deleted_at is null
      and f.created_at >= (b.lo::timestamp) at time zone 'UTC' and f.created_at < ((b.hi + 1)::timestamp) at time zone 'UTC'
    group by 1
  )
  select d.day,
    (select count(distinct act.user_id) from act where act.day = d.day),
    (select count(distinct act.user_id) from act where act.day > d.day - 7 and act.day <= d.day),
    (select count(distinct act.user_id) from act where act.day > d.day - 30 and act.day <= d.day),
    coalesce(sc.n, 0), coalesce(ml.n, 0)
  from d left join sc using (day) left join ml using (day)
  order by d.day
$$;

-- Successful scans by feature, bucketed by 'day' or 'week'.
create or replace function public.ops_feature_mix(p_start timestamptz, p_end timestamptz, p_bucket text default 'day')
returns table (bucket date, photo bigint, label bigint, text bigint)
language sql stable security definer set search_path = public as $$
  select date_trunc(case when p_bucket = 'week' then 'week' else 'day' end, l.created_at at time zone 'UTC')::date,
    count(*) filter (where l.feature = 'photo'),
    count(*) filter (where l.feature = 'label'),
    count(*) filter (where l.feature = 'text')
  from public.ai_usage_logs l
  where l.feature in ('photo', 'label', 'text') and l.status = 'success'
    and l.created_at >= p_start and l.created_at < p_end
  group by 1 order by 1
$$;

-- AI cost vs revenue for [p_start, p_end). losers = users (email + plan only)
-- whose AI cost in the period exceeds their net revenue in the period.
create or replace function public.ops_unit_economics(p_start timestamptz, p_end timestamptz, p_limit integer default 50)
returns jsonb language sql stable security definer set search_path = public as $$
  with cost as (
    select l.user_id, l.feature, sum(l.estimated_cost_usd) as usd, count(*) as requests,
      count(*) filter (where l.feature in ('photo', 'label', 'text') and l.status = 'success') as scans
    from public.ai_usage_logs l
    where l.status in ('success', 'error') and l.created_at >= p_start and l.created_at < p_end
    group by 1, 2
  ),
  ucost as (select c.user_id, sum(c.usd) as usd from cost c where c.user_id is not null group by 1),
  rev as (
    select t.user_id,
      sum(case when t.is_refund then -abs(t.net_usd) else t.net_usd end) as net,
      sum(case when t.is_refund then -abs(t.gross_usd) else t.gross_usd end) as gross
    from public.revenue_transactions t
    where t.environment = 'PRODUCTION' and t.occurred_at >= p_start and t.occurred_at < p_end
    group by 1
  ),
  losers as (
    select p.id, p.email, p.plan, uc.usd as cost, coalesce(r.net, 0) as revenue
    from ucost uc join public.profiles p on p.id = uc.user_id and p.role = 'user'
    left join rev r on r.user_id = uc.user_id
    where uc.usd > coalesce(r.net, 0)
  )
  select jsonb_build_object(
    'ai_cost_usd', (select coalesce(sum(usd), 0) from cost),
    'scan_cost_usd', (select coalesce(sum(usd), 0) from cost where feature in ('photo', 'label', 'text')),
    'scans', (select coalesce(sum(scans), 0) from cost),
    'users_with_ai_use', (select count(*) from ucost),
    'active_users', (select count(distinct a.user_id) from public.ops_activity(p_start, p_end, 'any') a),
    'paying_users', (select count(*) from public.ops_mrr_by_user(least(p_end, now()))),
    'paying_users_with_revenue', (select count(*) from rev where rev.user_id is not null and rev.net > 0),
    'net_revenue_usd', (select coalesce(sum(net), 0) from rev),
    'gross_revenue_usd', (select coalesce(sum(gross), 0) from rev),
    'by_feature', (select coalesce(jsonb_agg(jsonb_build_object('feature', x.feature, 'cost_usd', x.usd, 'requests', x.requests) order by x.usd desc), '[]'::jsonb)
       from (select feature, sum(usd) as usd, sum(requests) as requests from cost group by 1) x),
    'losers_total', (select count(*) from losers),
    'losers', (select coalesce(jsonb_agg(jsonb_build_object('user_id', l.id, 'email', l.email, 'plan', l.plan,
                 'cost_usd', round(l.cost, 4), 'revenue_usd', round(l.revenue, 4)) order by l.cost - l.revenue desc), '[]'::jsonb)
       from (select * from losers order by cost - revenue desc limit least(greatest(coalesce(p_limit, 50), 1), 500)) l)
  )
$$;

-- Acquisition for users who signed up in [p_start, p_end): sign-ups, activated
-- trials (≥ 1 successful scan), paid, net revenue to date and current MRR — by
-- source, by source/medium/campaign, by landing page and by blog post — plus
-- marketing spend per channel in the same dates.
create or replace function public.ops_attribution(p_start timestamptz, p_end timestamptz)
returns jsonb language sql stable security definer set search_path = public as $$
  with coh as (
    select p.id,
      public.ops_attr_source(ua.utm_source, ua.install_source, ua.referrer_host, ua.user_id is not null) as src,
      coalesce(nullif(lower(btrim(ua.utm_medium)), ''), '(none)') as med,
      coalesce(nullif(btrim(ua.utm_campaign), ''), '(none)') as camp,
      coalesce(nullif(ua.landing_path, ''), '(unknown)') as lp,
      ua.blog_slug as slug
    from public.profiles p left join public.user_attribution ua on ua.user_id = p.id
    where p.role = 'user' and p.created_at >= p_start and p.created_at < p_end
  ),
  m as (
    select coh.*,
      exists (select 1 from public.ai_usage_logs l where l.user_id = coh.id and l.feature in ('photo', 'label', 'text') and l.status = 'success') as activated,
      fp.paid_at is not null as paid,
      coalesce((select sum(case when t.is_refund then -abs(t.net_usd) else t.net_usd end) from public.revenue_transactions t
        where t.user_id = coh.id and t.environment = 'PRODUCTION'), 0) as revenue,
      coalesce(mr.mrr_usd, 0) as mrr
    from coh
    left join public.ops_first_paid() fp on fp.user_id = coh.id
    left join public.ops_mrr_by_user(now()) mr on mr.user_id = coh.id
  ),
  sp as (
    select lower(btrim(s.channel)) as channel, sum(s.amount_usd) as usd
    from public.marketing_spend s
    where s.spend_date >= (p_start at time zone 'UTC')::date and s.spend_date <= ((p_end - interval '1 microsecond') at time zone 'UTC')::date
    group by 1
  )
  select jsonb_build_object(
    'signups', (select count(*) from m),
    'by_source', (select coalesce(jsonb_agg(to_jsonb(x) order by x.signups desc, x.source), '[]'::jsonb) from (
       select src as source, count(*) as signups, count(*) filter (where activated) as trials, count(*) filter (where paid) as paid,
         round(sum(revenue), 2) as revenue_usd, round(sum(mrr), 2) as mrr_usd
       from m group by src order by 2 desc limit 100) x),
    'by_campaign', (select coalesce(jsonb_agg(to_jsonb(x) order by x.signups desc), '[]'::jsonb) from (
       select src as source, med as medium, camp as campaign, count(*) as signups, count(*) filter (where activated) as trials,
         count(*) filter (where paid) as paid, round(sum(revenue), 2) as revenue_usd
       from m group by 1, 2, 3 order by 4 desc limit 100) x),
    'by_landing', (select coalesce(jsonb_agg(to_jsonb(x) order by x.signups desc), '[]'::jsonb) from (
       select lp as landing_path, count(*) as signups, count(*) filter (where activated) as trials,
         count(*) filter (where paid) as paid, round(sum(revenue), 2) as revenue_usd
       from m group by 1 order by 2 desc limit 100) x),
    'by_blog', (select coalesce(jsonb_agg(to_jsonb(x) order by x.signups desc), '[]'::jsonb) from (
       select slug as blog_slug, count(*) as signups, count(*) filter (where activated) as trials,
         count(*) filter (where paid) as paid, round(sum(revenue), 2) as revenue_usd
       from m where slug is not null group by 1 order by 2 desc limit 100) x),
    'spend', (select coalesce(jsonb_agg(jsonb_build_object('channel', sp.channel, 'amount_usd', sp.usd) order by sp.usd desc), '[]'::jsonb) from sp)
  )
$$;

-- Lock down: service role only.
do $$
declare f text;
begin
  foreach f in array array[
    'public.ops_attr_source(text, text, text, boolean)', 'public.ops_first_paid()', 'public.ops_mrr_by_user(timestamptz)',
    'public.ops_subscribers_at(timestamptz)', 'public.ops_activity(timestamptz, timestamptz, text)',
    'public.ops_kpis(timestamptz, timestamptz)', 'public.ops_kpis_now()', 'public.ops_daily_series(timestamptz, timestamptz)',
    'public.ops_funnel(timestamptz, timestamptz, text, jsonb)', 'public.ops_retention_cohorts(integer, text)',
    'public.ops_retention_summary(timestamptz, timestamptz, text)', 'public.ops_active_users(timestamptz, timestamptz)',
    'public.ops_feature_mix(timestamptz, timestamptz, text)', 'public.ops_unit_economics(timestamptz, timestamptz, integer)',
    'public.ops_attribution(timestamptz, timestamptz)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;


-- =============================================================================
-- ops_billing.sql
-- =============================================================================
-- =============================================================================
-- Admin platform: RevenueCat billing metrics (MRR, movements, revenue summary).
-- Additive and idempotent. Only environment = 'PRODUCTION' rows count; sandbox
-- purchases are stored but never reach revenue metrics.
--
-- MRR model: every paid, non-refund transaction with a recurring billing
-- period covers [occurred_at, occurred_at + period + 1 day grace). A
-- subscription's MRR at time T is its latest such transaction at or before T,
-- if T is still inside that coverage and no refund for the subscription landed
-- between the charge and T. Amounts are the gross USD price normalised to a
-- month (annual ÷ 12, weekly × 52 ÷ 12). Lifetime/one-off purchases are
-- revenue but not MRR.
-- =============================================================================

create index if not exists revenue_tx_subscription on public.revenue_transactions (subscription_id, occurred_at desc);
create index if not exists revenue_tx_env_time on public.revenue_transactions (environment, occurred_at);
create index if not exists subscriptions_store_product on public.subscriptions (user_id, store, product_id);

create or replace function public.ops_period_interval(p_period text)
returns interval language sql immutable set search_path = public as $$
  select case p_period
    when 'monthly' then interval '1 month'
    when 'annual' then interval '1 year'
    when 'weekly' then interval '7 days'
    else null end
$$;

create or replace function public.ops_monthly_amount(p_period text, p_amount numeric)
returns numeric language sql immutable set search_path = public as $$
  select case p_period
    when 'monthly' then p_amount
    when 'annual' then p_amount / 12
    when 'weekly' then p_amount * 52 / 12
    else 0 end
$$;

-- Per-user MRR at an instant.
create or replace function public.ops_user_mrr_at(p_ts timestamptz)
returns table (user_id uuid, mrr numeric, billing_period text)
language sql stable set search_path = public as $$
  with paid as (
    select t.*, coalesce(t.subscription_id::text, t.user_id::text || ':' || coalesce(t.store, '') || ':' || coalesce(t.product_id, '')) as sub_key
    from public.revenue_transactions t
    where t.environment = 'PRODUCTION' and not t.is_refund and t.gross_usd > 0
      and t.user_id is not null and t.billing_period in ('monthly', 'annual', 'weekly')
      and t.occurred_at <= p_ts
  ),
  latest as (
    select distinct on (sub_key) * from paid order by sub_key, occurred_at desc
  ),
  live as (
    select l.* from latest l
    where p_ts < l.occurred_at + public.ops_period_interval(l.billing_period) + interval '1 day'
      and not exists (
        select 1 from public.revenue_transactions r
        where r.is_refund and r.environment = 'PRODUCTION'
          and r.occurred_at >= l.occurred_at and r.occurred_at <= p_ts
          and (
            (l.subscription_id is not null and r.subscription_id = l.subscription_id)
            or (l.subscription_id is null and r.user_id = l.user_id and r.product_id is not distinct from l.product_id)
          )
      )
  )
  select l.user_id,
         round(sum(public.ops_monthly_amount(l.billing_period, l.gross_usd)), 4) as mrr,
         (array_agg(l.billing_period order by public.ops_monthly_amount(l.billing_period, l.gross_usd) desc))[1] as billing_period
  from live l
  group by l.user_id
$$;

create or replace function public.ops_mrr_at(p_ts timestamptz)
returns numeric language sql stable set search_path = public as $$
  select coalesce(sum(mrr), 0) from public.ops_user_mrr_at(p_ts)
$$;

-- Month-by-month MRR waterfall for the last p_months calendar months (UTC),
-- the current month measured up to now. Amounts are positive; churned and
-- contraction are subtracted: ending = starting + new + reactivated + expansion − contraction − churned.
create or replace function public.ops_mrr_movements(p_months integer default 12)
returns table (
  month date,
  starting_mrr numeric,
  new_mrr numeric,
  reactivated_mrr numeric,
  expansion_mrr numeric,
  contraction_mrr numeric,
  churned_mrr numeric,
  ending_mrr numeric,
  starting_subscribers integer,
  ending_subscribers integer,
  new_subscribers integer,
  reactivated_subscribers integer,
  churned_subscribers integer
)
language sql stable set search_path = public as $$
  with months as (
    select m::date as month, m as m_start, least(m + interval '1 month', now()) as m_end
    from generate_series(
      date_trunc('month', now()) - make_interval(months => greatest(least(coalesce(p_months, 12), 36), 1) - 1),
      date_trunc('month', now()),
      interval '1 month'
    ) m
  ),
  first_paid as (
    select t.user_id, min(t.occurred_at) as first_at
    from public.revenue_transactions t
    where t.environment = 'PRODUCTION' and not t.is_refund and t.gross_usd > 0 and t.user_id is not null
    group by t.user_id
  ),
  per_user as (
    select mo.month, mo.m_start, x.user_id, sum(x.s) as s, sum(x.e) as e
    from months mo
    cross join lateral (
      select a.user_id, a.mrr as s, 0::numeric as e from public.ops_user_mrr_at(mo.m_start) a
      union all
      select b.user_id, 0::numeric, b.mrr from public.ops_user_mrr_at(mo.m_end) b
    ) x
    group by mo.month, mo.m_start, x.user_id
  ),
  classified as (
    select p.*,
      case
        when p.s <= 0 and p.e <= 0 then 'none'
        when p.s <= 0 and coalesce(fp.first_at < p.m_start, false) then 'reactivated'
        when p.s <= 0 then 'new'
        when p.e <= 0 then 'churned'
        when p.e > p.s then 'expansion'
        when p.e < p.s then 'contraction'
        else 'retained'
      end as kind
    from per_user p
    left join first_paid fp on fp.user_id = p.user_id
  )
  select mo.month,
    round(coalesce(sum(c.s), 0), 2),
    round(coalesce(sum(c.e) filter (where c.kind = 'new'), 0), 2),
    round(coalesce(sum(c.e) filter (where c.kind = 'reactivated'), 0), 2),
    round(coalesce(sum(c.e - c.s) filter (where c.kind = 'expansion'), 0), 2),
    round(coalesce(sum(c.s - c.e) filter (where c.kind = 'contraction'), 0), 2),
    round(coalesce(sum(c.s) filter (where c.kind = 'churned'), 0), 2),
    round(coalesce(sum(c.e), 0), 2),
    (count(*) filter (where c.s > 0))::int,
    (count(*) filter (where c.e > 0))::int,
    (count(*) filter (where c.kind = 'new'))::int,
    (count(*) filter (where c.kind = 'reactivated'))::int,
    (count(*) filter (where c.kind = 'churned'))::int
  from months mo
  left join classified c on c.month = mo.month
  group by mo.month
  order by mo.month
$$;

-- Everything the Revenue page needs for one date range, as JSON.
create or replace function public.ops_revenue_summary(p_start timestamptz, p_end timestamptz)
returns jsonb language plpgsql stable set search_path = public as $$
declare
  v_end timestamptz := least(p_end, now());
  v_start timestamptz := least(p_start, least(p_end, now()));
  v_tx jsonb;
  v_mov jsonb;
  v_plans jsonb;
  v_status jsonb;
  v_cohorts jsonb;
  v_trial jsonb;
  v_ai_total numeric;
  v_ai_paying numeric;
  v_mrr_start numeric;
  v_mrr_end numeric;
begin
  select jsonb_build_object(
    'gross_usd', round(coalesce(sum(gross_usd) filter (where not is_refund), 0), 2),
    'refunds_usd', round(coalesce(-sum(gross_usd) filter (where is_refund), 0), 2),
    'store_fees_usd', round(coalesce(sum(store_fee_usd), 0), 2),
    'net_usd', round(coalesce(sum(net_usd), 0), 2),
    'payments', count(*) filter (where not is_refund),
    'refunds', count(*) filter (where is_refund),
    'paying_customers', count(distinct user_id) filter (where not is_refund),
    'monthly_gross_usd', round(coalesce(sum(gross_usd) filter (where not is_refund and billing_period in ('monthly', 'weekly')), 0), 2),
    'annual_gross_usd', round(coalesce(sum(gross_usd) filter (where not is_refund and billing_period = 'annual'), 0), 2),
    'other_gross_usd', round(coalesce(sum(gross_usd) filter (where not is_refund and coalesce(billing_period, 'other') not in ('monthly', 'weekly', 'annual')), 0), 2)
  ) into v_tx
  from public.revenue_transactions
  where environment = 'PRODUCTION' and occurred_at >= p_start and occurred_at < p_end;

  -- Users paying at the start vs the end of the range.
  with s as (select * from public.ops_user_mrr_at(v_start)),
       e as (select * from public.ops_user_mrr_at(v_end)),
       j as (
         select coalesce(s.user_id, e.user_id) as user_id, coalesce(s.mrr, 0) as s, coalesce(e.mrr, 0) as e
         from s full join e on s.user_id = e.user_id
       ),
       fp as (
         select t.user_id, min(t.occurred_at) as first_at from public.revenue_transactions t
         where t.environment = 'PRODUCTION' and not t.is_refund and t.gross_usd > 0 group by t.user_id
       )
  select jsonb_build_object(
    'mrr_start', round(coalesce(sum(j.s), 0), 2),
    'mrr_end', round(coalesce(sum(j.e), 0), 2),
    'subscribers_start', count(*) filter (where j.s > 0),
    'subscribers_end', count(*) filter (where j.e > 0),
    'new_subscribers', count(*) filter (where j.s <= 0 and j.e > 0 and coalesce(fp.first_at >= v_start, true)),
    'reactivated_subscribers', count(*) filter (where j.s <= 0 and j.e > 0 and fp.first_at < v_start),
    'churned_subscribers', count(*) filter (where j.s > 0 and j.e <= 0),
    'new_mrr', round(coalesce(sum(j.e) filter (where j.s <= 0 and coalesce(fp.first_at >= v_start, true)), 0), 2),
    'reactivated_mrr', round(coalesce(sum(j.e) filter (where j.s <= 0 and fp.first_at < v_start), 0), 2),
    'churned_mrr', round(coalesce(sum(j.s) filter (where j.s > 0 and j.e <= 0), 0), 2),
    'expansion_mrr', round(coalesce(sum(j.e - j.s) filter (where j.s > 0 and j.e > j.s), 0), 2),
    'contraction_mrr', round(coalesce(sum(j.s - j.e) filter (where j.e > 0 and j.e < j.s), 0), 2)
  ) into v_mov
  from j left join fp on fp.user_id = j.user_id;

  v_mrr_start := (v_mov ->> 'mrr_start')::numeric;
  v_mrr_end := (v_mov ->> 'mrr_end')::numeric;

  select coalesce(jsonb_object_agg(bp, jsonb_build_object('subscribers', n, 'mrr', m)), '{}'::jsonb) into v_plans
  from (
    select coalesce(billing_period, 'other') as bp, count(*) as n, round(sum(mrr), 2) as m
    from public.ops_user_mrr_at(v_end) group by 1
  ) x;

  select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) into v_status
  from (select status, count(*) as n from public.subscriptions where environment = 'PRODUCTION' group by status) x;

  -- AI cost in the range: all users, and users who paid in the range or are paying at its end.
  select coalesce(sum(l.estimated_cost_usd), 0) into v_ai_total
  from public.ai_usage_logs l
  where l.status in ('success', 'error') and l.created_at >= p_start and l.created_at < p_end;

  select coalesce(sum(l.estimated_cost_usd), 0) into v_ai_paying
  from public.ai_usage_logs l
  where l.status in ('success', 'error') and l.created_at >= p_start and l.created_at < p_end
    and l.user_id in (
      select u.user_id from public.ops_user_mrr_at(v_end) u
      union
      select t.user_id from public.revenue_transactions t
      where t.environment = 'PRODUCTION' and not t.is_refund and t.occurred_at >= p_start and t.occurred_at < p_end and t.user_id is not null
    );

  -- Trial → paid: people who signed up in the range and have paid since.
  with fp as (
    select t.user_id, min(t.occurred_at) as first_at from public.revenue_transactions t
    where t.environment = 'PRODUCTION' and not t.is_refund and t.gross_usd > 0 and t.user_id is not null group by t.user_id
  )
  select jsonb_build_object(
    'signups', count(*),
    'converted', count(fp.user_id),
    'median_days_to_paid', round((percentile_cont(0.5) within group (order by extract(epoch from fp.first_at - p.created_at) / 86400))::numeric, 1)
  ) into v_trial
  from public.profiles p
  left join fp on fp.user_id = p.id
  where p.role = 'user' and p.created_at >= p_start and p.created_at < p_end;

  -- Conversion by signup cohort month (up to 12 months ending with the range).
  with fp as (
    select t.user_id, min(t.occurred_at) as first_at from public.revenue_transactions t
    where t.environment = 'PRODUCTION' and not t.is_refund and t.gross_usd > 0 and t.user_id is not null group by t.user_id
  ),
  months as (
    select m::date as month from generate_series(
      greatest(date_trunc('month', v_start), date_trunc('month', v_end) - interval '11 months'),
      date_trunc('month', v_end), interval '1 month') m
  )
  select coalesce(jsonb_agg(jsonb_build_object('month', to_char(mo.month, 'YYYY-MM'), 'signups', coalesce(c.signups, 0), 'converted', coalesce(c.converted, 0)) order by mo.month), '[]'::jsonb)
  into v_cohorts
  from months mo
  left join (
    select date_trunc('month', p.created_at)::date as month, count(*) as signups, count(fp.user_id) as converted
    from public.profiles p left join fp on fp.user_id = p.id
    where p.role = 'user'
    group by 1
  ) c on c.month = mo.month;

  return jsonb_build_object(
    'start', p_start,
    'end', p_end,
    'days', greatest(extract(epoch from (v_end - v_start)) / 86400, 0),
    'transactions', v_tx,
    'movement', v_mov,
    'arr_end', round(v_mrr_end * 12, 2),
    'by_plan', v_plans,
    'subscriptions_by_status', v_status,
    'ai_cost_usd', round(v_ai_total, 4),
    'ai_cost_paying_usd', round(v_ai_paying, 4),
    'trial_to_paid', v_trial,
    'cohorts', v_cohorts
  );
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.ops_period_interval(text)',
    'public.ops_monthly_amount(text, numeric)',
    'public.ops_user_mrr_at(timestamptz)',
    'public.ops_mrr_at(timestamptz)',
    'public.ops_mrr_movements(integer)',
    'public.ops_revenue_summary(timestamptz, timestamptz)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;


-- =============================================================================
-- ops_customers.sql
-- =============================================================================
-- =============================================================================
-- Admin platform: customers module (Users list, User 360, saved segments,
-- support inbox). Additive and idempotent. Run AFTER 20261214000001_admin_platform.sql.
-- Aggregates only: nothing here reads what anyone ate, weighed or photographed.
-- =============================================================================

-- 1. Support replies -------------------------------------------------------------------
-- A staff reply to a support message. Sent to the user by email when Resend is
-- configured (logged in message_log, category 'admin'); otherwise kept as an
-- internal note the team can follow up on.
create table if not exists public.support_replies (
  id              uuid primary key default gen_random_uuid(),
  message_id      uuid not null references public.support_messages (id) on delete cascade,
  user_id         uuid references public.profiles (id) on delete cascade,
  author_id       uuid references public.profiles (id) on delete set null,
  author_email    text check (author_email is null or char_length(author_email) <= 320),
  body            text not null check (char_length(body) between 1 and 5000),
  delivery        text not null default 'note' check (delivery in ('email', 'note')),
  email_status    text check (email_status is null or email_status in ('sent', 'failed', 'not_configured', 'suppressed', 'no_email')),
  message_log_id  uuid references public.message_log (id) on delete set null,
  created_at      timestamptz not null default now()
);
alter table public.support_replies enable row level security;
create index if not exists support_replies_message on public.support_replies (message_id, created_at);
create index if not exists support_replies_user on public.support_replies (user_id, created_at desc);

-- Users list filters.
create index if not exists user_facts_created on public.user_facts (created_at desc);

-- 2. Users list: filtered, sorted, paged, with a total -----------------------------------
-- Every value is quoted with %L, the sort column is whitelisted, rules compile
-- through ops_rule_sql. Returns {"total": n, "rows": [user_facts rows]}.
create or replace function public.ops_users_page(
  p_search text default null,
  p_plan text default null,
  p_subscription_status text default null,
  p_rules jsonb default null,
  p_signup_from timestamptz default null,
  p_signup_to timestamptz default null,
  p_source text default null,
  p_sort text default 'created_at',
  p_dir text default 'desc',
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_where text := 'true';
  v_pat text;
  v_sort text;
  v_dir text := case when lower(coalesce(p_dir, 'desc')) = 'asc' then 'asc' else 'desc' end;
  v_total bigint;
  v_rows jsonb;
begin
  if p_search is not null and btrim(p_search) <> '' then
    v_pat := '%' || replace(replace(replace(left(btrim(p_search), 200), '\', '\\'), '%', '\%'), '_', '\_') || '%';
    v_where := v_where || format(' and (f.email ilike %L or f.display_name ilike %L)', v_pat, v_pat);
  end if;
  if p_plan is not null and p_plan <> '' then
    v_where := v_where || format(' and f.plan = %L', p_plan);
  end if;
  if p_subscription_status is not null and p_subscription_status <> '' then
    if p_subscription_status = 'none' then
      v_where := v_where || ' and f.subscription_status is null';
    else
      v_where := v_where || format(' and f.subscription_status = %L', p_subscription_status);
    end if;
  end if;
  if p_source is not null and p_source <> '' then
    if p_source = 'unknown' then
      v_where := v_where || ' and f.attribution_source is null';
    else
      v_where := v_where || format(' and f.attribution_source = %L', p_source);
    end if;
  end if;
  if p_signup_from is not null then v_where := v_where || format(' and f.created_at >= %L::timestamptz', p_signup_from); end if;
  if p_signup_to is not null then v_where := v_where || format(' and f.created_at < %L::timestamptz', p_signup_to); end if;
  if p_rules is not null then v_where := v_where || ' and ' || public.ops_rule_sql(p_rules); end if;

  v_sort := case p_sort
    when 'email' then 'email' when 'display_name' then 'display_name' when 'plan' then 'plan'
    when 'subscription_status' then 'subscription_status' when 'scans_used' then 'scans_used'
    when 'scans_remaining' then 'scans_remaining' when 'last_active_at' then 'last_active_at'
    when 'mrr_usd' then 'mrr_usd' when 'ltv_usd' then 'ltv_usd' when 'ai_cost_usd_total' then 'ai_cost_usd_total'
    when 'meals_logged_7d' then 'meals_logged_7d' when 'attribution_source' then 'attribution_source'
    else 'created_at' end;

  execute format('select count(*) from public.user_facts f where %s', v_where) into v_total;
  execute format(
    'select coalesce(jsonb_agg(to_jsonb(x) - ''_rn'' order by x._rn), ''[]''::jsonb) from ('
    || 'select f.*, row_number() over (order by f.%I %s nulls last, f.user_id) as _rn '
    || 'from public.user_facts f where %s order by _rn limit %s offset %s) x',
    v_sort, v_dir, v_where, least(greatest(coalesce(p_limit, 50), 1), 1000), greatest(coalesce(p_offset, 0), 0)
  ) into v_rows;
  return jsonb_build_object('total', v_total, 'rows', v_rows);
end $$;

-- 3. Live member counts for every saved segment (one bad rule doesn't break the list).
create or replace function public.ops_saved_segment_counts()
returns table (segment_id uuid, member_count bigint, error text)
language plpgsql stable security definer set search_path = public as $$
declare s record;
begin
  for s in select id, rules from public.saved_segments order by name loop
    segment_id := s.id;
    begin
      member_count := public.ops_segment_count(s.rules);
      error := null;
    exception when others then
      member_count := null;
      error := left(sqlerrm, 200);
    end;
    return next;
  end loop;
end $$;

-- 4. One user's AI usage by feature (counts and cost only).
create or replace function public.ops_user_ai_usage(p_user uuid)
returns table (feature text, requests bigint, successes bigint, errors bigint, cost_usd numeric, last_at timestamptz)
language sql stable security definer set search_path = public as $$
  select l.feature::text,
         count(*),
         count(*) filter (where l.status = 'success'),
         count(*) filter (where l.status = 'error'),
         coalesce(sum(l.estimated_cost_usd), 0),
         max(l.created_at)
  from public.ai_usage_logs l
  where l.user_id = p_user
  group by l.feature
  order by count(*) desc
$$;

-- 5. Seeded saved segments (editable; never overwritten on re-run) -----------------------
insert into public.saved_segments (name, description, rules, seed_key) values
  ('Trial — 0 scans after 2+ days',
   'On the free trial, signed up at least 2 days ago and has not scanned anything yet.',
   '{"type":"group","op":"and","conditions":[{"type":"fact","field":"plan","operator":"eq","value":"trial"},{"type":"fact","field":"scans_used","operator":"eq","value":0},{"type":"fact","field":"days_since_signup","operator":"gte","value":2}]}',
   'trial_zero_scans'),
  ('Trial — 10+ scans',
   'On the free trial with 10 or more scans used: engaged, a good upgrade audience.',
   '{"type":"group","op":"and","conditions":[{"type":"fact","field":"plan","operator":"eq","value":"trial"},{"type":"fact","field":"scans_used","operator":"gte","value":10}]}',
   'trial_10_plus'),
  ('Trial — hit limit, not paid',
   'On the free trial with no scans remaining (used every trial scan) and still not paying.',
   '{"type":"group","op":"and","conditions":[{"type":"fact","field":"plan","operator":"eq","value":"trial"},{"type":"fact","field":"scans_remaining","operator":"eq","value":0}]}',
   'trial_hit_limit'),
  ('Paying — monthly',
   'On the monthly plan (kept in sync with RevenueCat).',
   '{"type":"group","op":"and","conditions":[{"type":"fact","field":"plan","operator":"eq","value":"monthly"}]}',
   'paying_monthly'),
  ('Paying — annual',
   'On the annual plan (kept in sync with RevenueCat).',
   '{"type":"group","op":"and","conditions":[{"type":"fact","field":"plan","operator":"eq","value":"annual"}]}',
   'paying_annual'),
  ('Billing issue',
   'Latest subscription has a billing problem or is in the store''s grace period.',
   '{"type":"group","op":"and","conditions":[{"type":"fact","field":"subscription_status","operator":"in","value":["billing_issue","in_grace"]}]}',
   'billing_issue'),
  ('Churned in last 30 days',
   'Subscription expired or was refunded, and the expiry or refund happened in the last 30 days.',
   '{"type":"group","op":"and","conditions":[{"type":"fact","field":"subscription_status","operator":"in","value":["expired","refunded"]},{"type":"group","op":"or","conditions":[{"type":"event","event":"subscription_expired","operator":"did","within_days":30},{"type":"event","event":"refunded","operator":"did","within_days":30}]}]}',
   'churned_30d'),
  ('Inactive 7+ days',
   'Active account with no app open, scan or meal logged for 7+ days (or never active and signed up 7+ days ago).',
   '{"type":"group","op":"and","conditions":[{"type":"fact","field":"status","operator":"eq","value":"active"},{"type":"group","op":"or","conditions":[{"type":"fact","field":"days_since_last_active","operator":"gte","value":7},{"type":"group","op":"and","conditions":[{"type":"fact","field":"last_active_at","operator":"is_not_set"},{"type":"fact","field":"days_since_signup","operator":"gte","value":7}]}]}]}',
   'inactive_7d')
on conflict (seed_key) do nothing;

-- 6. Lock down: service role only -----------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.ops_users_page(text, text, text, jsonb, timestamptz, timestamptz, text, text, text, integer, integer)',
    'public.ops_saved_segment_counts()',
    'public.ops_user_ai_usage(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;


-- =============================================================================
-- ops_messaging.sql
-- =============================================================================
-- =============================================================================
-- Admin platform: messaging helpers (email + push sending, broadcasts, stats)
-- and the email templates used by the seeded automation flows.
-- Additive and idempotent. Run AFTER 20261214000001_admin_platform.sql.
-- Counts only: nothing here reads health data.
-- =============================================================================

-- Push content and merge vars, so a transactional message can be resent as it was.
alter table public.message_log add column if not exists meta jsonb;
create index if not exists message_log_gate on public.message_log (user_id, channel, category, created_at desc);
create index if not exists message_log_template on public.message_log (template_id);

-- Marketing messages a user got on a channel since p_since (frequency cap).
create or replace function public.ops_marketing_sent_count(p_user uuid, p_channel text, p_since timestamptz)
returns table (n bigint, oldest timestamptz)
language sql stable security definer set search_path = public as $$
  select count(*)::bigint, min(coalesce(m.sent_at, m.created_at))
  from public.message_log m
  where m.user_id = p_user
    and m.channel = p_channel
    and m.category = 'marketing'
    and m.status not in ('skipped', 'failed')
    and m.created_at >= p_since
$$;

-- Broadcast recipient estimate: segment members and why some would be excluded.
-- Precedence matches exclusionFor() in src/lib/ops/messaging/gate-math.ts.
create or replace function public.ops_broadcast_estimate(p_rules jsonb, p_channel text, p_category text, p_apply_caps boolean, p_cap integer)
returns table (segment_total bigint, recipients bigint, disabled bigint, no_email bigint, suppressed bigint, unsubscribed bigint, no_push bigint, capped bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_channel not in ('email', 'push') then raise exception 'Unknown channel' using errcode = '22023'; end if;
  if p_category not in ('marketing', 'transactional') then raise exception 'Unknown category' using errcode = '22023'; end if;
  return query execute format($q$
    with m as (
      select f.user_id from public.user_facts f where %s
    ),
    r as (
      select case
        when p.id is null or p.status = 'disabled' then 'disabled'
        when $1 = 'email' and coalesce(p.email, '') = '' then 'no_email'
        when $1 = 'email' and exists (select 1 from public.email_suppressions s where s.email = lower(p.email)) then 'suppressed'
        when $1 = 'email' and $2 = 'marketing' and coalesce(ep.marketing_opt_in, true) = false then 'unsubscribed'
        when $1 = 'push' and not exists (select 1 from public.push_subscriptions ps where ps.user_id = m.user_id) then 'no_push'
        when $2 = 'marketing' and $3 and (
          select count(*) from public.message_log ml
          where ml.user_id = m.user_id and ml.channel = $1 and ml.category = 'marketing'
            and ml.status not in ('skipped', 'failed') and ml.created_at >= now() - interval '7 days'
        ) >= $4 then 'capped'
        else null end as reason
      from m
      left join public.profiles p on p.id = m.user_id
      left join public.email_preferences ep on ep.user_id = m.user_id
    )
    select count(*)::bigint,
      count(*) filter (where reason is null)::bigint,
      count(*) filter (where reason = 'disabled')::bigint,
      count(*) filter (where reason = 'no_email')::bigint,
      count(*) filter (where reason = 'suppressed')::bigint,
      count(*) filter (where reason = 'unsubscribed')::bigint,
      count(*) filter (where reason = 'no_push')::bigint,
      count(*) filter (where reason = 'capped')::bigint
    from r
  $q$, public.ops_rule_sql(p_rules))
  using p_channel, p_category, coalesce(p_apply_caps, true), greatest(coalesce(p_cap, 0), 0);
end $$;

-- Delivery funnel per flow, per broadcast and in total, for messages created in [p_start, p_end).
create or replace function public.ops_message_stats(p_start timestamptz, p_end timestamptz)
returns table (
  kind text, ref_id uuid, channel text, total bigint, sent bigint, delivered bigint, opened bigint, clicked bigint,
  bounced bigint, complained bigint, unsubscribed bigint, failed bigint, skipped bigint
)
language sql stable security definer set search_path = public as $$
  with m as (
    select * from public.message_log
    where created_at >= p_start and created_at < p_end
      and category not in ('test', 'admin')
  ),
  tagged as (
    select 'total'::text as kind, null::uuid as ref_id, m.* from m
    union all
    select 'flow', m.flow_id, m.* from m where m.flow_id is not null
    union all
    select 'broadcast', m.broadcast_id, m.* from m where m.broadcast_id is not null
  )
  select t.kind, t.ref_id, t.channel,
    count(*)::bigint,
    count(*) filter (where t.sent_at is not null or t.status in ('sent', 'delivered', 'opened', 'clicked', 'bounced', 'complained'))::bigint,
    count(*) filter (where t.delivered_at is not null or t.status in ('delivered', 'opened', 'clicked'))::bigint,
    count(*) filter (where t.opened_at is not null or t.status = 'opened' or t.clicked_at is not null)::bigint,
    count(*) filter (where t.clicked_at is not null or t.status = 'clicked')::bigint,
    count(*) filter (where t.bounced_at is not null or t.status = 'bounced')::bigint,
    count(*) filter (where t.complained_at is not null or t.status = 'complained')::bigint,
    count(*) filter (where t.unsubscribed_at is not null)::bigint,
    count(*) filter (where t.status = 'failed')::bigint,
    count(*) filter (where t.status = 'skipped')::bigint
  from tagged t
  group by t.kind, t.ref_id, t.channel
$$;

-- Per flow node: the same funnel for each send node.
create or replace function public.ops_flow_node_stats(p_start timestamptz, p_end timestamptz, p_flow uuid default null)
returns table (flow_id uuid, node_id text, channel text, sent bigint, delivered bigint, opened bigint, clicked bigint, bounced bigint, complained bigint, unsubscribed bigint, skipped bigint)
language sql stable security definer set search_path = public as $$
  select m.flow_id, m.node_id, m.channel,
    count(*) filter (where m.sent_at is not null)::bigint,
    count(*) filter (where m.delivered_at is not null)::bigint,
    count(*) filter (where m.opened_at is not null or m.clicked_at is not null)::bigint,
    count(*) filter (where m.clicked_at is not null)::bigint,
    count(*) filter (where m.bounced_at is not null)::bigint,
    count(*) filter (where m.complained_at is not null)::bigint,
    count(*) filter (where m.unsubscribed_at is not null)::bigint,
    count(*) filter (where m.status = 'skipped')::bigint
  from public.message_log m
  where m.flow_id is not null and m.created_at >= p_start and m.created_at < p_end
    and (p_flow is null or m.flow_id = p_flow)
  group by m.flow_id, m.node_id, m.channel
$$;

-- Per if/else branch: enrollments that took it and how many reached the flow goal.
create or replace function public.ops_flow_branch_stats(p_start timestamptz, p_end timestamptz, p_flow uuid default null)
returns table (flow_id uuid, node_id text, branch text, entered bigint, goal_met bigint)
language sql stable security definer set search_path = public as $$
  select sr.flow_id, sr.node_id, sr.branch,
    count(distinct sr.enrollment_id)::bigint,
    count(distinct sr.enrollment_id) filter (where e.status = 'goal_met')::bigint
  from public.automation_step_runs sr
  join public.automation_enrollments e on e.id = sr.enrollment_id
  where sr.branch is not null and sr.created_at >= p_start and sr.created_at < p_end
    and (p_flow is null or sr.flow_id = p_flow)
  group by sr.flow_id, sr.node_id, sr.branch
$$;

-- Per flow: enrollments that started in the range and their outcomes.
create or replace function public.ops_flow_goal_stats(p_start timestamptz, p_end timestamptz)
returns table (flow_id uuid, enrolled bigint, active bigint, goal_met bigint, completed bigint, exited bigint)
language sql stable security definer set search_path = public as $$
  select e.flow_id, count(*)::bigint,
    count(*) filter (where e.status = 'active')::bigint,
    count(*) filter (where e.status = 'goal_met')::bigint,
    count(*) filter (where e.status = 'completed')::bigint,
    count(*) filter (where e.status in ('exited', 'failed'))::bigint
  from public.automation_enrollments e
  where e.entered_at >= p_start and e.entered_at < p_end
  group by e.flow_id
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.ops_marketing_sent_count(uuid, text, timestamptz)',
    'public.ops_broadcast_estimate(jsonb, text, text, boolean, integer)',
    'public.ops_message_stats(timestamptz, timestamptz)',
    'public.ops_flow_node_stats(timestamptz, timestamptz, uuid)',
    'public.ops_flow_branch_stats(timestamptz, timestamptz, uuid)',
    'public.ops_flow_goal_stats(timestamptz, timestamptz)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- Seeded email templates (used by the seeded flows, which start paused). ------------
-- Prices match src/lib/site/config.ts (PRICING). Edit freely in Templates.
insert into public.email_templates (seed_key, name, category, subject, preheader, blocks) values
(
  'tpl_first_scan', 'Trial: first scan nudge', 'marketing',
  'Your first scan takes 5 seconds',
  'Point your camera at your next meal. That''s it.',
  $j$[
    {"id":"h1","type":"heading","text":"Your first scan takes 5 seconds","level":1},
    {"id":"p1","type":"paragraph","text":"Hi {{first_name|there}},\n\nYou signed up for Point & Eat but haven't scanned a meal yet. It's quicker than it sounds: open the app, point your camera at your plate and tap the button. We'll estimate the calories and macros for you."},
    {"id":"p2","type":"paragraph","text":"No typing and no hunting through food lists. You have {{scans_remaining|50}} free scans ready to go."},
    {"id":"b1","type":"button","label":"Scan my next meal","url":"{{app_url}}"},
    {"id":"p3","type":"paragraph","text":"Talk soon,\nThe Point & Eat team"}
  ]$j$::jsonb
),
(
  'tpl_on_a_roll', 'Trial: on a roll + upgrade', 'marketing',
  'You''re on a roll, {{first_name|friend}}',
  '{{scans_used|10}} meals scanned already. Nice work.',
  $j$[
    {"id":"h1","type":"heading","text":"You're on a roll","level":1},
    {"id":"p1","type":"paragraph","text":"Hi {{first_name|there}},\n\nYou've already scanned {{scans_used|10}} meals with Point & Eat. That's a real habit forming."},
    {"id":"p2","type":"paragraph","text":"You have {{scans_remaining}} free scans left. When you're ready to keep going, there are two plans:\n\nAnnual: $39.99 a year (about $3.33 a month)\nMonthly: $6.99 a month"},
    {"id":"b1","type":"button","label":"See plans in the app","url":"{{app_url}}"},
    {"id":"p3","type":"paragraph","text":"Either way, keep snapping. You're doing great.\nThe Point & Eat team"}
  ]$j$::jsonb
),
(
  'tpl_three_tips', 'Trial: 3 tips', 'marketing',
  '3 tips to get the most out of Point & Eat',
  'Labels, voice logging and restaurant meals.',
  $j$[
    {"id":"h1","type":"heading","text":"3 tips to get the most out of Point & Eat","level":1},
    {"id":"p1","type":"paragraph","text":"Hi {{first_name|there}}, here are three things people love once they find them:"},
    {"id":"h2","type":"heading","text":"1. Scan the label","level":2},
    {"id":"p2","type":"paragraph","text":"For packaged food, scan the nutrition label or barcode. Point & Eat uses the numbers printed right on the package."},
    {"id":"h3","type":"heading","text":"2. Just say what you ate","level":2},
    {"id":"p3","type":"paragraph","text":"No photo? Type or say something like \"two eggs and toast\" and it's logged."},
    {"id":"h4","type":"heading","text":"3. Eating out? Search the restaurant","level":2},
    {"id":"p4","type":"paragraph","text":"Menus from popular US chains are built in, so a burrito bowl is one search away."},
    {"id":"b1","type":"button","label":"Try one now","url":"{{app_url}}"}
  ]$j$::jsonb
),
(
  'tpl_10_left', 'Trial: 10 scans left', 'marketing',
  'You have 10 free scans left',
  'Here''s how to keep scanning when they run out.',
  $j$[
    {"id":"h1","type":"heading","text":"10 free scans left","level":1},
    {"id":"p1","type":"paragraph","text":"Hi {{first_name|there}},\n\nYou've used {{scans_used|40}} of your {{trial_scan_limit|50}} free scans. When they run out, pick a plan to keep scanning:"},
    {"id":"d1","type":"divider"},
    {"id":"h2","type":"heading","text":"Annual: $39.99 a year","level":2},
    {"id":"p2","type":"paragraph","text":"About $3.33 a month. Less than half the price of paying monthly for a year."},
    {"id":"h3","type":"heading","text":"Monthly: $6.99 a month","level":2},
    {"id":"p3","type":"paragraph","text":"Pay as you go and cancel any time."},
    {"id":"d2","type":"divider"},
    {"id":"b1","type":"button","label":"Choose a plan","url":"{{app_url}}"},
    {"id":"p4","type":"paragraph","text":"Your log and history stay with you whichever you choose."}
  ]$j$::jsonb
),
(
  'tpl_limit_reached', 'Trial: limit reached', 'marketing',
  'You''ve used all {{trial_scan_limit|50}} free scans',
  'Your log is safe. Here''s how to keep scanning.',
  $j$[
    {"id":"h1","type":"heading","text":"You've used all your free scans","level":1},
    {"id":"p1","type":"paragraph","text":"Hi {{first_name|there}},\n\nYou scanned {{scans_used|50}} meals with Point & Eat. Thanks for giving it a real try."},
    {"id":"p2","type":"paragraph","text":"Everything you logged is still there. To keep scanning, pick a plan in the app: Annual is $39.99 a year (about $3.33 a month) and Monthly is $6.99 a month."},
    {"id":"b1","type":"button","label":"Keep scanning","url":"{{app_url}}"},
    {"id":"p3","type":"paragraph","text":"Questions? Just reply to this email.\nThe Point & Eat team"}
  ]$j$::jsonb
),
(
  'tpl_annual_value', 'Trial: annual plan value', 'marketing',
  'The best deal in Point & Eat',
  'About $3.33 a month with Annual.',
  $j$[
    {"id":"h1","type":"heading","text":"About $3.33 a month","level":1},
    {"id":"p1","type":"paragraph","text":"Hi {{first_name|there}},\n\nIf you'd like to keep scanning your meals, the Annual plan is the best value: $39.99 for the whole year. That's less than half of what twelve months of Monthly ($6.99 a month) would cost."},
    {"id":"p2","type":"paragraph","text":"One payment, a full year of snapping your meals instead of typing them."},
    {"id":"b1","type":"button","label":"Get Annual","url":"{{app_url}}"},
    {"id":"p3","type":"paragraph","text":"Prefer to pay month to month? Monthly is in the app too."}
  ]$j$::jsonb
),
(
  'tpl_winback_inactive', 'Win-back: inactive', 'marketing',
  'We miss you, {{first_name|friend}}',
  'Your log is right where you left it.',
  $j$[
    {"id":"h1","type":"heading","text":"Your log is right where you left it","level":1},
    {"id":"p1","type":"paragraph","text":"Hi {{first_name|there}},\n\nIt's been a few days. No pressure, and no catching up needed."},
    {"id":"p2","type":"paragraph","text":"The quickest way back: next time you sit down to eat, snap one photo. That's all it takes to pick up where you left off."},
    {"id":"b1","type":"button","label":"Open Point & Eat","url":"{{app_url}}"}
  ]$j$::jsonb
),
(
  'tpl_billing_issue_1', 'Billing issue: first notice', 'transactional',
  'Update your payment method',
  'Your last Point & Eat payment didn''t go through.',
  $j$[
    {"id":"h1","type":"heading","text":"Your payment didn't go through","level":1},
    {"id":"p1","type":"paragraph","text":"Hi {{first_name|there}},\n\nWe couldn't renew your Point & Eat subscription because the payment was declined. To keep your plan active, update your payment method with the store you subscribed through:"},
    {"id":"p2","type":"paragraph","text":"iPhone: open Settings, tap your name, then Payment & Shipping.\nAndroid: open Google Play, tap your profile, then Payments & subscriptions."},
    {"id":"p3","type":"paragraph","text":"Once it's updated, the store retries the payment on its own. Nothing else to do."},
    {"id":"b1","type":"button","label":"Open Point & Eat","url":"{{app_url}}"}
  ]$j$::jsonb
),
(
  'tpl_billing_issue_2', 'Billing issue: reminder', 'transactional',
  'Reminder: update your payment method',
  'Your Point & Eat subscription is still on hold.',
  $j$[
    {"id":"h1","type":"heading","text":"Your subscription is still on hold","level":1},
    {"id":"p1","type":"paragraph","text":"Hi {{first_name|there}},\n\nA quick reminder: the payment for your Point & Eat subscription still hasn't gone through. If it isn't updated, your plan will end."},
    {"id":"p2","type":"paragraph","text":"iPhone: Settings, then your name, then Payment & Shipping.\nAndroid: Google Play, then your profile, then Payments & subscriptions."},
    {"id":"p3","type":"paragraph","text":"Already fixed it? Thank you, you can ignore this email."}
  ]$j$::jsonb
),
(
  'tpl_cancel_survey', 'Cancellation: one-question survey', 'marketing',
  'Quick question: why did you cancel?',
  'One question, ten seconds.',
  $j$[
    {"id":"h1","type":"heading","text":"Can we ask one question?","level":1},
    {"id":"p1","type":"paragraph","text":"Hi {{first_name|there}},\n\nWe noticed you cancelled Point & Eat. We'd really like to know why. It's one question and takes about ten seconds."},
    {"id":"b1","type":"button","label":"Answer one question","url":"{{cancel_survey_url}}"},
    {"id":"p2","type":"paragraph","text":"Your answer goes straight to the two of us who build the app. And if you change your mind, your account and log are still here.\n\nThanks,\nThe Point & Eat team"}
  ]$j$::jsonb
),
(
  'tpl_welcome_paid', 'Paid: welcome + tips', 'transactional',
  'Thanks for subscribing to Point & Eat',
  'Your plan is active. A few tips to get the most from it.',
  $j$[
    {"id":"h1","type":"heading","text":"Thank you, {{first_name|friend}}","level":1},
    {"id":"p1","type":"paragraph","text":"Your Point & Eat plan is active. Thanks for supporting a small team. It means a lot."},
    {"id":"h2","type":"heading","text":"A few tips","level":2},
    {"id":"p2","type":"paragraph","text":"Snap meals as you eat them. It's faster than remembering later.\nScan the label for packaged food.\nNo photo? Type or say what you ate."},
    {"id":"b1","type":"button","label":"Open Point & Eat","url":"{{app_url}}"},
    {"id":"p3","type":"paragraph","text":"You can manage or cancel your subscription any time in your App Store or Google Play settings. Questions? Just reply."}
  ]$j$::jsonb
)
on conflict (seed_key) do nothing;


-- =============================================================================
-- ops_automations.sql
-- =============================================================================
-- =============================================================================
-- Point & Eat admin: automations engine helpers + the seven starter flows.
-- Run AFTER 20261214000001_admin_platform.sql and 20261214000005 (messaging:
-- seeds the email templates these flows reference). Idempotent.
--
-- Seeded flows are created PAUSED with a published version 1, so nothing sends
-- until an Owner presses Activate.
-- =============================================================================

-- 1. Indexes the engine leans on ------------------------------------------------------
create index if not exists automation_enrollments_flow_user on public.automation_enrollments (flow_id, user_id, entered_at desc);
create index if not exists automation_enrollments_waiting on public.automation_enrollments (user_id) where status = 'active' and waiting_for is not null;
create index if not exists automation_step_runs_enrollment on public.automation_step_runs (enrollment_id);
create index if not exists automation_step_runs_branch on public.automation_step_runs (flow_id, node_id, branch) where branch is not null;
create index if not exists message_log_enrollment on public.message_log (enrollment_id, created_at desc) where enrollment_id is not null;

-- 2. Segment-entered trigger state ----------------------------------------------------
-- Who was already in the trigger segment, so only NEW entrants enroll. The first
-- sweep after a flow goes live records a baseline and enrolls nobody.
create table if not exists public.automation_segment_members (
  flow_id    uuid not null references public.automation_flows (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  seen_at    timestamptz not null default now(),
  primary key (flow_id, user_id)
);
alter table public.automation_segment_members enable row level security;

create table if not exists public.automation_sweep_state (
  flow_id         uuid primary key references public.automation_flows (id) on delete cascade,
  segment_id      uuid,
  initialized_at  timestamptz not null default now()
);
alter table public.automation_sweep_state enable row level security;

-- 3. Claim due enrollments (only for ACTIVE flows: pausing a flow freezes its users) ---
create or replace function public.ops_claim_due_enrollments(p_limit integer default 100, p_lease_seconds integer default 120)
returns setof public.automation_enrollments language plpgsql security definer set search_path = public as $$
begin
  return query
  with due as (
    select e.id from public.automation_enrollments e
    join public.automation_flows f on f.id = e.flow_id and f.status = 'active'
    where e.status = 'active' and e.next_run_at is not null and e.next_run_at <= now()
    order by e.next_run_at
    limit least(greatest(p_limit, 1), 1000)
    for update of e skip locked
  )
  update public.automation_enrollments e
  set next_run_at = now() + make_interval(secs => p_lease_seconds)
  from due where e.id = due.id
  returning e.*;
end $$;

-- 4. Sweep triggers: users who match a time-based trigger right now ------------------
-- inactivity / onboarding_incomplete / renewal_in_days / segment_entered. Users the
-- re-entry policy blocks are left out (the app re-checks re-entry + audience).
create or replace function public.ops_automation_sweep_candidates(p_flow uuid, p_limit integer default 200)
returns table (user_id uuid) language plpgsql security definer set search_path = public as $$
declare
  v_graph jsonb;
  v_settings jsonb;
  v_trigger jsonb;
  v_kind text;
  v_mode text;
  v_days integer;
  v_n integer;
  v_events text[];
  v_rules jsonb;
  v_seg uuid;
  v_rule_sql text;
  v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 1000);
begin
  select v.graph, v.settings into v_graph, v_settings
  from public.automation_flows f join public.automation_flow_versions v on v.id = f.published_version_id
  where f.id = p_flow and f.status = 'active';
  if v_graph is null then return; end if;
  select n -> 'data' into v_trigger from jsonb_array_elements(coalesce(v_graph -> 'nodes', '[]'::jsonb)) n where n ->> 'type' = 'trigger' limit 1;
  if v_trigger is null then return; end if;
  v_kind := v_trigger ->> 'kind';
  v_mode := coalesce(v_settings #>> '{reentry,mode}', 'once');
  v_days := greatest(coalesce((v_settings #>> '{reentry,days}')::integer, 30), 1);

  if v_kind = 'inactivity' then
    v_n := greatest(coalesce((v_trigger ->> 'days')::integer, 3), 1);
    select array_agg(x) into v_events
    from jsonb_array_elements_text(coalesce(v_trigger -> 'events', '[]'::jsonb)) x
    where x in ('app_opened', 'meal_logged', 'scan_completed');
    v_events := coalesce(v_events, array['app_opened']);
    -- Became inactive recently (last activity N..N+7 days ago), so turning a flow
    -- on doesn't message everyone who drifted away months ago.
    return query
      select p.id from public.profiles p
      where p.status = 'active'
        and p.created_at <= now() - make_interval(days => v_n)
        and not exists (
          select 1 from public.events ev
          where ev.user_id = p.id and ev.name = any (v_events) and ev.occurred_at > now() - make_interval(days => v_n))
        and coalesce(
          (select max(ev.occurred_at) from public.events ev where ev.user_id = p.id and ev.name = any (v_events)),
          p.created_at) > now() - make_interval(days => v_n + 7)
        and not exists (
          select 1 from public.automation_enrollments e
          where e.flow_id = p_flow and e.user_id = p.id
            and (e.status = 'active' or v_mode = 'once' or e.entered_at > now() - make_interval(days => v_days)))
      order by p.id
      limit v_limit;
  elsif v_kind = 'onboarding_incomplete' then
    v_n := greatest(coalesce((v_trigger ->> 'hours')::integer, 24), 1);
    return query
      select p.id from public.profiles p
      where p.status = 'active' and not p.onboarding_completed
        and p.created_at <= now() - make_interval(hours => v_n)
        and p.created_at > now() - make_interval(hours => v_n) - interval '7 days'
        and not exists (
          select 1 from public.automation_enrollments e
          where e.flow_id = p_flow and e.user_id = p.id
            and (e.status = 'active' or v_mode = 'once' or e.entered_at > now() - make_interval(days => v_days)))
      order by p.id
      limit v_limit;
  elsif v_kind = 'subscription' and v_trigger ->> 'event' = 'renewal_in_days' then
    v_n := greatest(coalesce((v_trigger ->> 'days')::integer, 3), 1);
    return query
      select distinct s.user_id from public.subscriptions s
      join public.profiles p on p.id = s.user_id
      where p.status = 'active' and s.environment = 'PRODUCTION'
        and s.status in ('active', 'trialing') and s.will_renew
        and s.current_period_end > now() + make_interval(days => v_n - 1)
        and s.current_period_end <= now() + make_interval(days => v_n)
        and not exists (
          select 1 from public.automation_enrollments e
          where e.flow_id = p_flow and e.user_id = s.user_id
            and (e.status = 'active' or v_mode = 'once' or e.entered_at > now() - make_interval(days => v_days)))
      order by s.user_id
      limit v_limit;
  elsif v_kind = 'segment_entered' then
    begin
      v_seg := (v_trigger ->> 'segment_id')::uuid;
    exception when others then
      return;
    end;
    select rules into v_rules from public.saved_segments where id = v_seg;
    if v_rules is null then return; end if;
    v_rule_sql := public.ops_rule_sql(v_rules);
    -- A different segment than last time: start a fresh baseline.
    if exists (select 1 from public.automation_sweep_state where flow_id = p_flow and segment_id is distinct from v_seg) then
      delete from public.automation_segment_members where flow_id = p_flow;
      delete from public.automation_sweep_state where flow_id = p_flow;
    end if;
    -- People who left the segment can enter again later.
    execute format(
      'delete from public.automation_segment_members m where m.flow_id = %L and not exists (select 1 from public.user_facts f where f.user_id = m.user_id and %s)',
      p_flow, v_rule_sql);
    if not exists (select 1 from public.automation_sweep_state where flow_id = p_flow) then
      execute format(
        'insert into public.automation_segment_members (flow_id, user_id) select %L, f.user_id from public.user_facts f where %s on conflict do nothing',
        p_flow, v_rule_sql);
      insert into public.automation_sweep_state (flow_id, segment_id) values (p_flow, v_seg) on conflict (flow_id) do nothing;
      return;
    end if;
    return query execute format(
      'with fresh as (
         select f.user_id from public.user_facts f
         where f.status = ''active'' and %s
           and not exists (select 1 from public.automation_segment_members m where m.flow_id = %L and m.user_id = f.user_id)
         order by f.user_id limit %s
       ), ins as (
         insert into public.automation_segment_members (flow_id, user_id) select %L, fresh.user_id from fresh on conflict do nothing
       )
       select fresh.user_id from fresh',
      v_rule_sql, p_flow, v_limit, p_flow);
  end if;
end $$;

-- 5. Stats for the builder (live node counts, branch conversion) ----------------------
create or replace function public.ops_automation_flow_stats(p_flow uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'waiting', coalesce((
      select jsonb_object_agg(current_node, n) from (
        select current_node, count(*) as n from public.automation_enrollments
        where flow_id = p_flow and status = 'active' and current_node is not null group by current_node) x), '{}'::jsonb),
    'passed', coalesce((
      select jsonb_object_agg(node_id, n) from (
        select node_id, count(distinct enrollment_id) as n from public.automation_step_runs
        where flow_id = p_flow group by node_id) x), '{}'::jsonb),
    'outcomes', coalesce((
      select jsonb_agg(jsonb_build_object('node_id', node_id, 'outcome', outcome, 'n', n)) from (
        select node_id, outcome, count(*) as n from public.automation_step_runs
        where flow_id = p_flow group by node_id, outcome) x), '[]'::jsonb),
    'branches', coalesce((
      select jsonb_agg(jsonb_build_object('node_id', node_id, 'branch', branch, 'entered', n, 'goal_met', g)) from (
        select r.node_id, r.branch, count(distinct r.enrollment_id) as n,
               count(distinct r.enrollment_id) filter (where e.status = 'goal_met') as g
        from public.automation_step_runs r
        join public.automation_enrollments e on e.id = r.enrollment_id
        where r.flow_id = p_flow and r.branch is not null
        group by r.node_id, r.branch) x), '[]'::jsonb),
    'totals', (
      select jsonb_build_object(
        'entered', count(*),
        'active', count(*) filter (where status = 'active'),
        'goal_met', count(*) filter (where status = 'goal_met'),
        'completed', count(*) filter (where status = 'completed'),
        'exited', count(*) filter (where status in ('exited', 'failed')))
      from public.automation_enrollments where flow_id = p_flow)
  )
$$;

create or replace function public.ops_automation_list_stats(p_start timestamptz, p_end timestamptz)
returns table (flow_id uuid, active bigint, entered bigint, goal_met bigint, entered_total bigint, goal_met_total bigint, messages_sent bigint)
language sql stable security definer set search_path = public as $$
  select f.id,
    (select count(*) from public.automation_enrollments e where e.flow_id = f.id and e.status = 'active'),
    (select count(*) from public.automation_enrollments e where e.flow_id = f.id and e.entered_at >= p_start and e.entered_at < p_end),
    (select count(*) from public.automation_enrollments e where e.flow_id = f.id and e.status = 'goal_met' and e.entered_at >= p_start and e.entered_at < p_end),
    (select count(*) from public.automation_enrollments e where e.flow_id = f.id),
    (select count(*) from public.automation_enrollments e where e.flow_id = f.id and e.status = 'goal_met'),
    (select count(*) from public.message_log m where m.flow_id = f.id and m.status not in ('queued', 'failed', 'skipped') and m.created_at >= p_start and m.created_at < p_end)
  from public.automation_flows f
$$;

-- 6. Lock down -------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.ops_claim_due_enrollments(integer, integer)',
    'public.ops_automation_sweep_candidates(uuid, integer)',
    'public.ops_automation_flow_stats(uuid)',
    'public.ops_automation_list_stats(timestamptz, timestamptz)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- 7. Seed flows (paused, with a published version 1) ----------------------------------
-- Graph JSON mirrors src/lib/ops/automations/seeds.ts (a unit test keeps them equal).
-- "seed:<key>" template references are swapped for email_templates ids.
create or replace function pg_temp.ops_resolve_seed_refs(p_graph jsonb)
returns jsonb language plpgsql as $$
declare
  v_text text := p_graph::text;
  r record;
begin
  if position('"seed:' in v_text) = 0 then return p_graph; end if;
  for r in select id, seed_key from public.email_templates where seed_key is not null loop
    v_text := replace(v_text, '"seed:' || r.seed_key || '"', '"' || r.id::text || '"');
  end loop;
  return v_text::jsonb;
end $$;

create or replace function pg_temp.ops_seed_flow(p_key text, p_name text, p_desc text, p_graph jsonb, p_settings jsonb)
returns void language plpgsql as $$
declare
  v_graph jsonb := pg_temp.ops_resolve_seed_refs(p_graph);
  v_flow uuid;
  v_ver uuid;
begin
  insert into public.automation_flows (name, description, status, graph, settings, seed_key)
  values (p_name, p_desc, 'paused', v_graph, p_settings, p_key)
  on conflict (seed_key) do nothing
  returning id into v_flow;
  if v_flow is null then return; end if;
  insert into public.automation_flow_versions (flow_id, version, graph, settings)
  values (v_flow, 1, v_graph, p_settings)
  returning id into v_ver;
  update public.automation_flows set published_version_id = v_ver where id = v_flow;
end $$;

do $seed$
begin
  perform pg_temp.ops_seed_flow(
    'flow_trial_nurture',
    'Trial nurture',
    'New sign-ups: nudge a first scan, celebrate early momentum, or share tips.',
    $graph${"nodes":[{"id":"trigger","type":"trigger","position":{"x":260,"y":0},"data":{"kind":"signed_up"}},{"id":"wait_1d","type":"wait","position":{"x":260,"y":150},"data":{"kind":"duration","amount":1,"unit":"days"}},{"id":"check_scans","type":"branch","position":{"x":260,"y":300},"data":{"branches":[{"id":"no_scans","label":"No scans yet","rule":{"type":"group","op":"and","conditions":[{"type":"fact","field":"scans_used","operator":"eq","value":0}]}},{"id":"on_a_roll","label":"10+ scans","rule":{"type":"group","op":"and","conditions":[{"type":"fact","field":"scans_used","operator":"gte","value":10}]}}]}},{"id":"email_first_scan","type":"send_email","position":{"x":-40,"y":450},"data":{"template_id":"seed:tpl_first_scan"}},{"id":"wait_2d","type":"wait","position":{"x":-40,"y":600},"data":{"kind":"duration","amount":2,"unit":"days"}},{"id":"still_zero","type":"branch","position":{"x":-40,"y":750},"data":{"branches":[{"id":"still_none","label":"Still no scans","rule":{"type":"group","op":"and","conditions":[{"type":"fact","field":"scans_used","operator":"eq","value":0}]}}]}},{"id":"push_nudge","type":"send_push","position":{"x":-190,"y":900},"data":{"title":"Your first scan takes 5 seconds","body":"Point your camera at your next meal — we'll do the counting.","url":"/","fallback_email_template_id":null,"fallback_after_hours":null}},{"id":"exit_nudge","type":"exit","position":{"x":-190,"y":1050},"data":{}},{"id":"exit_scanned","type":"exit","position":{"x":110,"y":900},"data":{}},{"id":"email_on_a_roll","type":"send_email","position":{"x":260,"y":450},"data":{"template_id":"seed:tpl_on_a_roll"}},{"id":"exit_roll","type":"exit","position":{"x":260,"y":600},"data":{}},{"id":"email_tips","type":"send_email","position":{"x":560,"y":450},"data":{"template_id":"seed:tpl_three_tips"}},{"id":"exit_tips","type":"exit","position":{"x":560,"y":600},"data":{}}],"edges":[{"id":"e_trigger_out","source":"trigger","sourceHandle":"out","target":"wait_1d"},{"id":"e_wait_1d_out","source":"wait_1d","sourceHandle":"out","target":"check_scans"},{"id":"e_check_scans_no_scans","source":"check_scans","sourceHandle":"no_scans","target":"email_first_scan"},{"id":"e_check_scans_on_a_roll","source":"check_scans","sourceHandle":"on_a_roll","target":"email_on_a_roll"},{"id":"e_check_scans_else","source":"check_scans","sourceHandle":"else","target":"email_tips"},{"id":"e_email_first_scan_out","source":"email_first_scan","sourceHandle":"out","target":"wait_2d"},{"id":"e_wait_2d_out","source":"wait_2d","sourceHandle":"out","target":"still_zero"},{"id":"e_still_zero_still_none","source":"still_zero","sourceHandle":"still_none","target":"push_nudge"},{"id":"e_still_zero_else","source":"still_zero","sourceHandle":"else","target":"exit_scanned"},{"id":"e_push_nudge_out","source":"push_nudge","sourceHandle":"out","target":"exit_nudge"},{"id":"e_email_on_a_roll_out","source":"email_on_a_roll","sourceHandle":"out","target":"exit_roll"},{"id":"e_email_tips_out","source":"email_tips","sourceHandle":"out","target":"exit_tips"}]}$graph$::jsonb,
    $settings${"goal":{"event":"trial_converted","window_days":7},"reentry":{"mode":"once"},"audience_segment_id":null,"apply_caps":true}$settings$::jsonb
  );
  perform pg_temp.ops_seed_flow(
    'flow_trial_warning',
    'Trial limit warning',
    '10 scans left: show what the plans include before they run out.',
    $graph${"nodes":[{"id":"trigger","type":"trigger","position":{"x":260,"y":0},"data":{"kind":"trial_limit","which":"warning"}},{"id":"email_10_left","type":"send_email","position":{"x":260,"y":150},"data":{"template_id":"seed:tpl_10_left"}},{"id":"exit","type":"exit","position":{"x":260,"y":300},"data":{}}],"edges":[{"id":"e_trigger_out","source":"trigger","sourceHandle":"out","target":"email_10_left"},{"id":"e_email_10_left_out","source":"email_10_left","sourceHandle":"out","target":"exit"}]}$graph$::jsonb,
    $settings${"goal":{"event":"trial_converted","window_days":7},"reentry":{"mode":"once"},"audience_segment_id":null,"apply_caps":true}$settings$::jsonb
  );
  perform pg_temp.ops_seed_flow(
    'flow_trial_reached',
    'Trial limit reached',
    'Used every free scan: explain the plans now, then the annual value two days later.',
    $graph${"nodes":[{"id":"trigger","type":"trigger","position":{"x":260,"y":0},"data":{"kind":"trial_limit","which":"reached"}},{"id":"email_limit","type":"send_email","position":{"x":260,"y":150},"data":{"template_id":"seed:tpl_limit_reached"}},{"id":"wait_2d","type":"wait","position":{"x":260,"y":300},"data":{"kind":"duration","amount":2,"unit":"days"}},{"id":"check_paid","type":"branch","position":{"x":260,"y":450},"data":{"branches":[{"id":"still_trial","label":"Not converted","rule":{"type":"group","op":"and","conditions":[{"type":"fact","field":"plan","operator":"eq","value":"trial"}]}}]}},{"id":"email_annual","type":"send_email","position":{"x":110,"y":600},"data":{"template_id":"seed:tpl_annual_value"}},{"id":"exit_annual","type":"exit","position":{"x":110,"y":750},"data":{}},{"id":"exit_paid","type":"exit","position":{"x":410,"y":600},"data":{}}],"edges":[{"id":"e_trigger_out","source":"trigger","sourceHandle":"out","target":"email_limit"},{"id":"e_email_limit_out","source":"email_limit","sourceHandle":"out","target":"wait_2d"},{"id":"e_wait_2d_out","source":"wait_2d","sourceHandle":"out","target":"check_paid"},{"id":"e_check_paid_still_trial","source":"check_paid","sourceHandle":"still_trial","target":"email_annual"},{"id":"e_check_paid_else","source":"check_paid","sourceHandle":"else","target":"exit_paid"},{"id":"e_email_annual_out","source":"email_annual","sourceHandle":"out","target":"exit_annual"}]}$graph$::jsonb,
    $settings${"goal":{"event":"trial_converted","window_days":7},"reentry":{"mode":"once"},"audience_segment_id":null,"apply_caps":true}$settings$::jsonb
  );
  perform pg_temp.ops_seed_flow(
    'flow_winback_inactive',
    'Inactivity win-back',
    'Three days without opening the app: a friendly push, then an email if they''re still away.',
    $graph${"nodes":[{"id":"trigger","type":"trigger","position":{"x":260,"y":0},"data":{"kind":"inactivity","events":["app_opened"],"days":3}},{"id":"push_miss_you","type":"send_push","position":{"x":260,"y":150},"data":{"title":"Your meals miss you","body":"Snap one photo and you're back on track — it takes 5 seconds.","url":"/","fallback_email_template_id":null,"fallback_after_hours":null}},{"id":"wait_2d","type":"wait","position":{"x":260,"y":300},"data":{"kind":"duration","amount":2,"unit":"days"}},{"id":"still_away","type":"branch","position":{"x":260,"y":450},"data":{"branches":[{"id":"inactive","label":"Still inactive","rule":{"type":"group","op":"and","conditions":[{"type":"enrollment_event","event":"app_opened","operator":"did_not"}]}}]}},{"id":"email_winback","type":"send_email","position":{"x":110,"y":600},"data":{"template_id":"seed:tpl_winback_inactive"}},{"id":"exit_email","type":"exit","position":{"x":110,"y":750},"data":{}},{"id":"exit_back","type":"exit","position":{"x":410,"y":600},"data":{}}],"edges":[{"id":"e_trigger_out","source":"trigger","sourceHandle":"out","target":"push_miss_you"},{"id":"e_push_miss_you_out","source":"push_miss_you","sourceHandle":"out","target":"wait_2d"},{"id":"e_wait_2d_out","source":"wait_2d","sourceHandle":"out","target":"still_away"},{"id":"e_still_away_inactive","source":"still_away","sourceHandle":"inactive","target":"email_winback"},{"id":"e_still_away_else","source":"still_away","sourceHandle":"else","target":"exit_back"},{"id":"e_email_winback_out","source":"email_winback","sourceHandle":"out","target":"exit_email"}]}$graph$::jsonb,
    $settings${"goal":{"event":"app_opened","window_days":7},"reentry":{"mode":"after_days","days":30},"audience_segment_id":null,"apply_caps":true}$settings$::jsonb
  );
  perform pg_temp.ops_seed_flow(
    'flow_billing_issue',
    'Billing issue',
    'Payment failed: ask them to update their payment method, with one reminder.',
    $graph${"nodes":[{"id":"trigger","type":"trigger","position":{"x":260,"y":0},"data":{"kind":"subscription","event":"billing_issue"}},{"id":"email_billing_1","type":"send_email","position":{"x":260,"y":150},"data":{"template_id":"seed:tpl_billing_issue_1"}},{"id":"wait_3d","type":"wait","position":{"x":260,"y":300},"data":{"kind":"duration","amount":3,"unit":"days"}},{"id":"still_issue","type":"branch","position":{"x":260,"y":450},"data":{"branches":[{"id":"unresolved","label":"Still failing","rule":{"type":"group","op":"and","conditions":[{"type":"fact","field":"subscription_status","operator":"eq","value":"billing_issue"}]}}]}},{"id":"email_billing_2","type":"send_email","position":{"x":110,"y":600},"data":{"template_id":"seed:tpl_billing_issue_2"}},{"id":"exit_reminded","type":"exit","position":{"x":110,"y":750},"data":{}},{"id":"exit_fixed","type":"exit","position":{"x":410,"y":600},"data":{}}],"edges":[{"id":"e_trigger_out","source":"trigger","sourceHandle":"out","target":"email_billing_1"},{"id":"e_email_billing_1_out","source":"email_billing_1","sourceHandle":"out","target":"wait_3d"},{"id":"e_wait_3d_out","source":"wait_3d","sourceHandle":"out","target":"still_issue"},{"id":"e_still_issue_unresolved","source":"still_issue","sourceHandle":"unresolved","target":"email_billing_2"},{"id":"e_still_issue_else","source":"still_issue","sourceHandle":"else","target":"exit_fixed"},{"id":"e_email_billing_2_out","source":"email_billing_2","sourceHandle":"out","target":"exit_reminded"}]}$graph$::jsonb,
    $settings${"goal":{"event":"subscription_renewed","window_days":7},"reentry":{"mode":"after_days","days":30},"audience_segment_id":null,"apply_caps":false}$settings$::jsonb
  );
  perform pg_temp.ops_seed_flow(
    'flow_cancel_winback',
    'Cancellation win-back',
    'Three days after cancelling: ask one question — why did you cancel?',
    $graph${"nodes":[{"id":"trigger","type":"trigger","position":{"x":260,"y":0},"data":{"kind":"subscription","event":"cancelled"}},{"id":"wait_3d","type":"wait","position":{"x":260,"y":150},"data":{"kind":"duration","amount":3,"unit":"days"}},{"id":"email_survey","type":"send_email","position":{"x":260,"y":300},"data":{"template_id":"seed:tpl_cancel_survey"}},{"id":"exit","type":"exit","position":{"x":260,"y":450},"data":{}}],"edges":[{"id":"e_trigger_out","source":"trigger","sourceHandle":"out","target":"wait_3d"},{"id":"e_wait_3d_out","source":"wait_3d","sourceHandle":"out","target":"email_survey"},{"id":"e_email_survey_out","source":"email_survey","sourceHandle":"out","target":"exit"}]}$graph$::jsonb,
    $settings${"goal":null,"reentry":{"mode":"after_days","days":90},"audience_segment_id":null,"apply_caps":true}$settings$::jsonb
  );
  perform pg_temp.ops_seed_flow(
    'flow_welcome_paid',
    'Welcome to paid',
    'Thank new subscribers and share tips to get the most from their plan.',
    $graph${"nodes":[{"id":"trigger","type":"trigger","position":{"x":260,"y":0},"data":{"kind":"subscription","event":"started"}},{"id":"email_welcome","type":"send_email","position":{"x":260,"y":150},"data":{"template_id":"seed:tpl_welcome_paid"}},{"id":"exit","type":"exit","position":{"x":260,"y":300},"data":{}}],"edges":[{"id":"e_trigger_out","source":"trigger","sourceHandle":"out","target":"email_welcome"},{"id":"e_email_welcome_out","source":"email_welcome","sourceHandle":"out","target":"exit"}]}$graph$::jsonb,
    $settings${"goal":null,"reentry":{"mode":"once"},"audience_segment_id":null,"apply_caps":false}$settings$::jsonb
  );
end $seed$;

-- If the templates arrived after the flows were seeded, resolve their references now.
update public.automation_flows set graph = pg_temp.ops_resolve_seed_refs(graph)
where seed_key is not null and position('"seed:' in graph::text) > 0;
update public.automation_flow_versions v set graph = pg_temp.ops_resolve_seed_refs(v.graph)
from public.automation_flows f
where f.id = v.flow_id and f.seed_key is not null and position('"seed:' in v.graph::text) > 0;
