-- Billing metrics: MRR at a point in time, monthly movements, revenue summary.
\set ON_ERROR_STOP on
\set QUIET on

-- Applies cleanly a second time.
\ir ../../supabase/migrations/20261214000003_ops_billing.sql

insert into auth.users (id, email, email_confirmed_at) values
  ('bbbbbbbb-0000-0000-0000-000000000001', 'monthly@example.com', now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'annual@example.com', now()),
  ('bbbbbbbb-0000-0000-0000-000000000003', 'churned@example.com', now()),
  ('bbbbbbbb-0000-0000-0000-000000000004', 'refunded@example.com', now()),
  ('bbbbbbbb-0000-0000-0000-000000000005', 'sandbox@example.com', now());

insert into public.subscriptions (id, user_id, store, original_transaction_id, product_id, status, billing_period, price_usd, environment) values
  ('cccccccc-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'app_store', 'bt-1', 'pe_monthly', 'active', 'monthly', 10, 'PRODUCTION'),
  ('cccccccc-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', 'app_store', 'bt-2', 'pe_annual', 'active', 'annual', 120, 'PRODUCTION'),
  ('cccccccc-0000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-000000000003', 'play_store', 'bt-3', 'pe_monthly', 'expired', 'monthly', 10, 'PRODUCTION'),
  ('cccccccc-0000-0000-0000-000000000004', 'bbbbbbbb-0000-0000-0000-000000000004', 'app_store', 'bt-4', 'pe_monthly', 'refunded', 'monthly', 10, 'PRODUCTION'),
  ('cccccccc-0000-0000-0000-000000000005', 'bbbbbbbb-0000-0000-0000-000000000005', 'app_store', 'bt-5', 'pe_monthly', 'active', 'monthly', 10, 'SANDBOX');

insert into public.revenue_transactions (user_id, subscription_id, rc_event_id, store, product_id, billing_period, period_type, gross_usd, store_fee_usd, net_usd, is_refund, environment, occurred_at) values
  ('bbbbbbbb-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'b-1a', 'app_store', 'pe_monthly', 'monthly', 'normal', 10, 1.5, 8.5, false, 'PRODUCTION', now() - interval '45 days'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'b-1b', 'app_store', 'pe_monthly', 'monthly', 'normal', 10, 1.5, 8.5, false, 'PRODUCTION', now() - interval '15 days'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000002', 'b-2', 'app_store', 'pe_annual', 'annual', 'normal', 120, 18, 102, false, 'PRODUCTION', now() - interval '100 days'),
  ('bbbbbbbb-0000-0000-0000-000000000003', 'cccccccc-0000-0000-0000-000000000003', 'b-3', 'play_store', 'pe_monthly', 'monthly', 'normal', 10, 1.5, 8.5, false, 'PRODUCTION', now() - interval '70 days'),
  ('bbbbbbbb-0000-0000-0000-000000000004', 'cccccccc-0000-0000-0000-000000000004', 'b-4', 'app_store', 'pe_monthly', 'monthly', 'normal', 10, 1.5, 8.5, false, 'PRODUCTION', now() - interval '5 days'),
  ('bbbbbbbb-0000-0000-0000-000000000004', 'cccccccc-0000-0000-0000-000000000004', 'b-4r', 'app_store', 'pe_monthly', 'monthly', 'normal', -10, -1.5, -8.5, true, 'PRODUCTION', now() - interval '2 days'),
  ('bbbbbbbb-0000-0000-0000-000000000005', 'cccccccc-0000-0000-0000-000000000005', 'b-5', 'app_store', 'pe_monthly', 'monthly', 'normal', 10, 1.5, 8.5, false, 'SANDBOX', now() - interval '3 days');

do $$
declare v numeric; s jsonb; bad int;
begin
  v := public.ops_mrr_at(now());
  if v <> 20 then raise exception 'FAIL: MRR now should be 20 (monthly 10 + annual 120/12), got %', v; end if;
  v := public.ops_mrr_at(now() - interval '50 days');
  if v <> 20 then raise exception 'FAIL: MRR 50 days ago should be 20 (annual + churned user), got %', v; end if;
  v := public.ops_mrr_at(now() - interval '3 days');
  if v <> 30 then raise exception 'FAIL: MRR before the refund should include it (30), got %', v; end if;
  raise notice 'PASS: MRR at a point in time (annual ÷ 12, refunds end coverage, sandbox excluded)';

  select count(*) into bad from public.ops_mrr_movements(4) m
  where m.ending_mrr <> m.starting_mrr + m.new_mrr + m.reactivated_mrr + m.expansion_mrr - m.contraction_mrr - m.churned_mrr;
  if bad > 0 then raise exception 'FAIL: MRR movements do not reconcile in % months', bad; end if;
  if (select ending_mrr from public.ops_mrr_movements(4) order by month desc limit 1) <> 20 then
    raise exception 'FAIL: current month should end at the current MRR';
  end if;
  if (select count(*) from public.ops_mrr_movements(4)) <> 4 then raise exception 'FAIL: movements month count'; end if;
  if (select sum(churned_subscribers) from public.ops_mrr_movements(4)) < 1 then raise exception 'FAIL: churned user not counted'; end if;
  raise notice 'PASS: monthly MRR movements reconcile';

  s := public.ops_revenue_summary(now() - interval '30 days', now());
  if (s #>> '{transactions,gross_usd}')::numeric <> 20 then raise exception 'FAIL: gross (got %)', s #>> '{transactions,gross_usd}'; end if;
  if (s #>> '{transactions,refunds_usd}')::numeric <> 10 then raise exception 'FAIL: refunds amount'; end if;
  if (s #>> '{transactions,refunds}')::int <> 1 or (s #>> '{transactions,payments}')::int <> 2 then raise exception 'FAIL: refund/payment counts'; end if;
  if (s #>> '{transactions,net_usd}')::numeric <> 8.5 then raise exception 'FAIL: net after fees and refunds (got %)', s #>> '{transactions,net_usd}'; end if;
  if (s #>> '{transactions,store_fees_usd}')::numeric <> 1.5 then raise exception 'FAIL: store fees'; end if;
  if (s #>> '{movement,mrr_end}')::numeric <> 20 then raise exception 'FAIL: summary MRR end'; end if;
  if (s #>> '{arr_end}')::numeric <> 240 then raise exception 'FAIL: ARR'; end if;
  if (s #>> '{by_plan,annual,subscribers}')::int <> 1 or (s #>> '{by_plan,monthly,subscribers}')::int <> 1 then raise exception 'FAIL: subscribers by plan %', s -> 'by_plan'; end if;
  if (s #>> '{movement,churned_subscribers}')::int <> 0 then raise exception 'FAIL: no churn in the last 30 days (got %)', s #>> '{movement,churned_subscribers}'; end if;
  if (public.ops_revenue_summary(now() - interval '60 days', now()) #>> '{movement,churned_subscribers}')::int <> 1 then raise exception 'FAIL: churned user in the last 60 days'; end if;
  if jsonb_array_length(s -> 'cohorts') < 1 then raise exception 'FAIL: cohorts'; end if;
  if (s #>> '{subscriptions_by_status,active}')::int <> 2 then raise exception 'FAIL: status counts exclude sandbox'; end if;
  raise notice 'PASS: revenue summary (gross, fees, refunds, net, plans, churn)';

  if has_function_privilege('anon', 'public.ops_revenue_summary(timestamptz, timestamptz)', 'execute')
     or has_function_privilege('authenticated', 'public.ops_mrr_movements(integer)', 'execute') then
    raise exception 'FAIL: billing metrics callable by end users';
  end if;
  raise notice 'PASS: billing metric functions are service-role only';
end $$;
