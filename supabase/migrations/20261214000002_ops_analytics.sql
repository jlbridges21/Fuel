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
       where m.channel = 'email' and m.category <> 'test' and m.sent_at >= p_start and m.sent_at < p_end
         and m.status not in ('queued', 'skipped', 'failed')),
    'emails_delivered', (select count(*) from public.message_log m
       where m.channel = 'email' and m.category <> 'test' and m.sent_at >= p_start and m.sent_at < p_end
         and (m.delivered_at is not null or m.status in ('delivered', 'opened', 'clicked'))),
    'emails_opened', (select count(*) from public.message_log m
       where m.channel = 'email' and m.category <> 'test' and m.sent_at >= p_start and m.sent_at < p_end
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
