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
