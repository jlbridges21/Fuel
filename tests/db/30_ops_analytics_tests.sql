-- Admin analytics SQL: KPIs, funnel, retention, unit economics, attribution.
\set ON_ERROR_STOP on
\set QUIET on

-- The migration applies cleanly a second time.
\ir ../../supabase/migrations/20261214000002_ops_analytics.sql

insert into auth.users (id, email, email_confirmed_at) values
  ('bbbbbbbb-0000-0000-0000-000000000001', 'payer@example.com', now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'tiktoker@example.com', now()),
  ('bbbbbbbb-0000-0000-0000-000000000003', 'owner@example.com', now());
update public.profiles set created_at = now() - interval '20 days' where id = 'bbbbbbbb-0000-0000-0000-000000000001';
update public.profiles set created_at = now() - interval '3 days' where id = 'bbbbbbbb-0000-0000-0000-000000000002';
update public.profiles set role = 'super_admin' where id = 'bbbbbbbb-0000-0000-0000-000000000003';
update public.profiles set onboarding_completed = true where id = 'bbbbbbbb-0000-0000-0000-000000000001';

-- Payer: 6 scans over days 1..6, paywall, a paid monthly subscription 10 days ago.
insert into public.ai_usage_logs (user_id, request_id, feature, provider, model, status, estimated_cost_usd, created_at)
select 'bbbbbbbb-0000-0000-0000-000000000001', gen_random_uuid(), 'photo', 'openai', 'test', 'success', 0.01,
       now() - interval '20 days' + make_interval(days => g)
from generate_series(1, 6) g;
-- TikTok user: one expensive scan, no revenue. Staff usage must not count as a user.
insert into public.ai_usage_logs (user_id, request_id, feature, provider, model, status, estimated_cost_usd, created_at) values
  ('bbbbbbbb-0000-0000-0000-000000000002', gen_random_uuid(), 'label', 'openai', 'test', 'success', 0.50, now() - interval '2 days'),
  ('bbbbbbbb-0000-0000-0000-000000000003', gen_random_uuid(), 'photo', 'openai', 'test', 'success', 0.01, now() - interval '1 day');
insert into public.events (user_id, name, occurred_at) values
  ('bbbbbbbb-0000-0000-0000-000000000001', 'paywall_viewed', now() - interval '12 days'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'app_opened', now() - interval '20 days' + interval '1 day 1 hour'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'app_opened', now() - interval '20 days' + interval '7 days 1 hour'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'app_opened', now() - interval '3 days' + interval '1 hour');
insert into public.subscriptions (user_id, store, original_transaction_id, product_id, status, billing_period, price_usd, purchased_at, first_paid_at)
values ('bbbbbbbb-0000-0000-0000-000000000001', 'app_store', 'tx-analytics-1', 'monthly', 'active', 'monthly', 9.99, now() - interval '10 days', now() - interval '10 days');
insert into public.revenue_transactions (user_id, store, gross_usd, store_fee_usd, net_usd, occurred_at)
values ('bbbbbbbb-0000-0000-0000-000000000001', 'app_store', 9.99, 1.50, 8.49, now() - interval '10 days');
insert into public.revenue_transactions (user_id, store, gross_usd, store_fee_usd, net_usd, occurred_at, environment)
values ('bbbbbbbb-0000-0000-0000-000000000001', 'app_store', 99, 15, 84, now() - interval '9 days', 'SANDBOX');
insert into public.user_attribution (user_id, utm_source, utm_medium, landing_path, blog_slug)
values ('bbbbbbbb-0000-0000-0000-000000000002', 'TikTok', 'paid', '/blog/high-protein', 'high-protein');
insert into public.marketing_spend (spend_date, channel, amount_usd) values (current_date - 2, 'tiktok', 30);

do $$
declare k jsonb; n jsonb;
begin
  k := public.ops_kpis(now() - interval '30 days', now() - interval '1 hour');
  if (k ->> 'new_signups')::int <> 2 then raise exception 'FAIL: new_signups %', k ->> 'new_signups'; end if;
  if (k ->> 'paying_subscribers')::int <> 1 then raise exception 'FAIL: paying_subscribers %', k ->> 'paying_subscribers'; end if;
  if (k ->> 'mrr_usd')::numeric <> 9.99 then raise exception 'FAIL: mrr %', k ->> 'mrr_usd'; end if;
  if (k ->> 'net_revenue_usd')::numeric <> 8.49 then raise exception 'FAIL: net revenue (sandbox must not count) %', k ->> 'net_revenue_usd'; end if;
  if (k ->> 'scans')::int <> 8 then raise exception 'FAIL: scans %', k ->> 'scans'; end if;
  if (k ->> 'cohort_converted')::int <> 1 or (k ->> 'paid_conversions')::int <> 1 then raise exception 'FAIL: conversions %', k; end if;
  if (k ->> 'mau')::int <> 2 then raise exception 'FAIL: mau (staff excluded) %', k ->> 'mau'; end if;
  if k -> 'top_sources' -> 0 ->> 'source' not in ('tiktok', 'unattributed') then raise exception 'FAIL: top sources %', k -> 'top_sources'; end if;
  -- 15 days ago, the payer was already paying; a month earlier, nobody had signed up.
  k := public.ops_kpis(now() - interval '60 days', now() - interval '30 days' - interval '1 hour');
  if (k ->> 'new_signups')::int <> 0 or (k ->> 'paying_subscribers')::int <> 0 then raise exception 'FAIL: previous period %', k; end if;
  if (select subscribers from public.ops_subscribers_at(now() - interval '5 days')) <> 1 then raise exception 'FAIL: historical subscribers'; end if;
  n := public.ops_kpis_now();
  if (n ->> 'active_trials')::int < 1 then raise exception 'FAIL: active trials %', n ->> 'active_trials'; end if;
  if (select sum(signups) from public.ops_daily_series(now() - interval '30 days', now() - interval '1 hour')) <> 2 then raise exception 'FAIL: daily series signups'; end if;
  if (select sum(conversions) from public.ops_daily_series(now() - interval '30 days', now() - interval '1 hour')) <> 1 then raise exception 'FAIL: daily series conversions'; end if;
  raise notice 'PASS: ops_kpis, ops_kpis_now and ops_daily_series';
end $$;

do $$ begin perform public.ops_refresh_user_facts(); end $$;

do $$
declare f jsonb; s jsonb;
begin
  f := public.ops_funnel(now() - interval '30 days', now() - interval '1 hour', null, null);
  if (f ->> 'cohort')::int <> 2 then raise exception 'FAIL: funnel cohort %', f; end if;
  select x into s from jsonb_array_elements(f -> 'steps') x where x ->> 'key' = 'first_scan';
  if (s ->> 'reached')::int <> 2 or (s ->> 'in_order')::int <> 1 then raise exception 'FAIL: first_scan step %', s; end if;
  select x into s from jsonb_array_elements(f -> 'steps') x where x ->> 'key' = 'fifth_scan';
  if (s ->> 'reached')::int <> 1 then raise exception 'FAIL: fifth_scan %', s; end if;
  select x into s from jsonb_array_elements(f -> 'steps') x where x ->> 'key' = 'paid';
  if (s ->> 'reached')::int <> 1 then raise exception 'FAIL: paid %', s; end if;
  select x into s from jsonb_array_elements(f -> 'steps') x where x ->> 'key' = 'fifth_scan';
  if abs((s ->> 'median_seconds')::numeric - 4 * 86400) > 5 then raise exception 'FAIL: median first→fifth scan %', s; end if;
  f := public.ops_funnel(now() - interval '30 days', now() - interval '1 hour', 'tiktok', null);
  if (f ->> 'cohort')::int <> 1 then raise exception 'FAIL: funnel source filter %', f ->> 'cohort'; end if;
  f := public.ops_funnel(now() - interval '30 days', now() - interval '1 hour', null, '{"type":"fact","field":"scans_used","operator":"gte","value":5}');
  if (f ->> 'cohort')::int <> 1 then raise exception 'FAIL: funnel segment filter %', f ->> 'cohort'; end if;
  begin
    perform public.ops_funnel(now() - interval '30 days', now() - interval '1 hour', null, '{"type":"fact","field":"plan; drop table x","operator":"eq","value":"x"}');
    raise exception 'FAIL: funnel accepted a bad segment field';
  exception when invalid_parameter_value then null;
  end;
  raise notice 'PASS: ops_funnel counts, medians, source and segment filters';
end $$;

do $$
declare r jsonb; d jsonb;
begin
  r := public.ops_retention_summary(now() - interval '30 days', now() - interval '1 hour', 'app_opened');
  select x into d from jsonb_array_elements(r -> 'days') x where (x ->> 'day')::int = 1;
  if (d ->> 'eligible')::int <> 2 or (d ->> 'retained')::int <> 1 then raise exception 'FAIL: D1 %', d; end if;
  select x into d from jsonb_array_elements(r -> 'days') x where (x ->> 'day')::int = 7;
  if (d ->> 'eligible')::int <> 1 or (d ->> 'retained')::int <> 1 then raise exception 'FAIL: D7 %', d; end if;
  if (select sum(cohort_size) from public.ops_retention_cohorts(12, 'app_opened') where week_offset = 0) < 2 then
    raise exception 'FAIL: cohort sizes';
  end if;
  if (select sum(active_users) from public.ops_retention_cohorts(12, 'app_opened') where week_offset = 1) <> 1 then
    raise exception 'FAIL: week 1 retention';
  end if;
  if (select sum(scans) from public.ops_active_users(now() - interval '30 days', now() - interval '1 hour')) <> 7 then
    raise exception 'FAIL: active users scans (staff excluded)';
  end if;
  if (select max(mau) from public.ops_active_users(now() - interval '30 days', now() - interval '1 hour')) < 2 then raise exception 'FAIL: mau series'; end if;
  if (select sum(photo) + sum(label) from public.ops_feature_mix(now() - interval '30 days', now() - interval '1 hour', 'week')) <> 8 then
    raise exception 'FAIL: feature mix';
  end if;
  raise notice 'PASS: retention cohorts, D1/D7/D30, active users and feature mix';
end $$;

do $$
declare u jsonb; a jsonb; s jsonb;
begin
  u := public.ops_unit_economics(now() - interval '30 days', now() - interval '1 hour', 50);
  if (u ->> 'losers_total')::int <> 1 or u -> 'losers' -> 0 ->> 'email' <> 'tiktoker@example.com' then raise exception 'FAIL: losers %', u -> 'losers'; end if;
  if (u ->> 'net_revenue_usd')::numeric <> 8.49 then raise exception 'FAIL: unit economics revenue'; end if;
  if (u ->> 'paying_users')::int <> 1 then raise exception 'FAIL: unit economics paying users'; end if;
  a := public.ops_attribution(now() - interval '30 days', now() - interval '1 hour');
  select x into s from jsonb_array_elements(a -> 'by_source') x where x ->> 'source' = 'tiktok';
  if (s ->> 'signups')::int <> 1 or (s ->> 'trials')::int <> 1 or (s ->> 'paid')::int <> 0 then raise exception 'FAIL: attribution tiktok %', s; end if;
  select x into s from jsonb_array_elements(a -> 'by_source') x where x ->> 'source' = 'unattributed';
  if (s ->> 'paid')::int <> 1 or (s ->> 'revenue_usd')::numeric <> 8.49 or (s ->> 'mrr_usd')::numeric <> 9.99 then raise exception 'FAIL: attribution unattributed %', s; end if;
  if a -> 'by_blog' -> 0 ->> 'blog_slug' <> 'high-protein' then raise exception 'FAIL: by_blog'; end if;
  if (a -> 'spend' -> 0 ->> 'amount_usd')::numeric <> 30 then raise exception 'FAIL: spend %', a -> 'spend'; end if;
  raise notice 'PASS: ops_unit_economics and ops_attribution';
end $$;

-- Service role only.
set role authenticated;
do $$ begin
  begin
    perform public.ops_kpis(now() - interval '1 day', now());
    raise exception 'FAIL: authenticated can call ops_kpis';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ops_unit_economics(now() - interval '1 day', now(), 10);
    raise exception 'FAIL: authenticated can call ops_unit_economics';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS: analytics functions are service-role only';
end $$;
reset role;

delete from public.marketing_spend where channel = 'tiktok' and amount_usd = 30;
delete from public.revenue_transactions where user_id = 'bbbbbbbb-0000-0000-0000-000000000001';
delete from auth.users where id in ('bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000003');
