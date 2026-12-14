-- Admin customers module: users paging, segment seeds/counts, AI usage, support replies.
\set ON_ERROR_STOP on
\set QUIET on

-- Idempotent: the migration applies cleanly a second time and doesn't duplicate seeds.
\ir ../../supabase/migrations/20261214000004_ops_customers.sql

do $$ begin
  if (select count(*) from public.saved_segments where seed_key in ('trial_zero_scans', 'trial_10_plus', 'trial_hit_limit', 'paying_monthly', 'paying_annual', 'billing_issue', 'churned_30d', 'inactive_7d')) <> 8 then
    raise exception 'FAIL: expected exactly 8 seeded segments';
  end if;
  raise notice 'PASS: 8 starter segments seeded once';
end $$;

insert into auth.users (id, email, email_confirmed_at) values
  ('cccccccc-0000-0000-0000-000000000001', 'cust_zero@example.com', now()),
  ('cccccccc-0000-0000-0000-000000000002', 'cust_busy@example.com', now()),
  ('cccccccc-0000-0000-0000-000000000003', 'cust_paid@example.com', now()),
  ('cccccccc-0000-0000-0000-000000000004', 'cust_100%_x@example.com', now());
update public.profiles set created_at = now() - interval '5 days', display_name = 'Zero Scans' where id = 'cccccccc-0000-0000-0000-000000000001';
update public.profiles set created_at = now() - interval '3 days', trial_scan_limit = 12 where id = 'cccccccc-0000-0000-0000-000000000002';
update public.profiles set plan = 'monthly' where id = 'cccccccc-0000-0000-0000-000000000003';
insert into public.ai_usage_logs (user_id, request_id, feature, provider, model, status, estimated_cost_usd)
select 'cccccccc-0000-0000-0000-000000000002', gen_random_uuid(), 'photo', 'openai', 'test', 'success', 0.02 from generate_series(1, 12);
insert into public.ai_usage_logs (user_id, request_id, feature, provider, model, status, estimated_cost_usd)
values ('cccccccc-0000-0000-0000-000000000002', gen_random_uuid(), 'label', 'openai', 'test', 'error', 0.01);
insert into public.user_attribution (user_id, utm_source) values ('cccccccc-0000-0000-0000-000000000003', 'google');
do $$ begin perform public.ops_refresh_user_facts(); end $$;

-- Seeded segment rules compile and match the right people.
do $$
declare
  r jsonb;
  ids uuid[];
begin
  select rules into r from public.saved_segments where seed_key = 'trial_zero_scans';
  select array_agg(user_id) into ids from public.ops_segment_member_ids(r, null, 1000);
  if not ('cccccccc-0000-0000-0000-000000000001' = any(ids)) or 'cccccccc-0000-0000-0000-000000000002' = any(ids) then
    raise exception 'FAIL: trial_zero_scans membership';
  end if;
  select rules into r from public.saved_segments where seed_key = 'trial_hit_limit';
  select array_agg(user_id) into ids from public.ops_segment_member_ids(r, null, 1000);
  if not ('cccccccc-0000-0000-0000-000000000002' = any(ids)) then raise exception 'FAIL: trial_hit_limit membership'; end if;
  select rules into r from public.saved_segments where seed_key = 'paying_monthly';
  select array_agg(user_id) into ids from public.ops_segment_member_ids(r, null, 1000);
  if not ('cccccccc-0000-0000-0000-000000000003' = any(ids)) then raise exception 'FAIL: paying_monthly membership'; end if;
  for r in select rules from public.saved_segments where seed_key is not null loop
    perform public.ops_segment_count(r);
  end loop;
  raise notice 'PASS: seeded segments compile and match';
end $$;

-- Live counts for every segment; a broken rule reports an error instead of failing the list.
insert into public.saved_segments (name, rules) values ('broken test segment', '{"type":"group","op":"and","conditions":[{"type":"segment","segment_id":"00000000-0000-0000-0000-000000000000"}]}');
do $$
declare v record;
begin
  select * into v from public.ops_saved_segment_counts() c join public.saved_segments s on s.id = c.segment_id where s.name = 'broken test segment';
  if v.error is null or v.member_count is not null then raise exception 'FAIL: broken segment should report an error'; end if;
  select * into v from public.ops_saved_segment_counts() c join public.saved_segments s on s.id = c.segment_id where s.seed_key = 'paying_monthly';
  if v.error is not null or v.member_count < 1 then raise exception 'FAIL: segment count in list'; end if;
  raise notice 'PASS: ops_saved_segment_counts';
end $$;
delete from public.saved_segments where name = 'broken test segment';

-- Users page: filters, sort, paging, total; search and sort are injection-safe.
do $$
declare j jsonb;
begin
  j := public.ops_users_page(p_search => 'cust_');
  if (j ->> 'total')::int <> 4 then raise exception 'FAIL: search total (got %)', j ->> 'total'; end if;
  j := public.ops_users_page(p_search => 'CUST_BUSY');
  if (j ->> 'total')::int <> 1 or j -> 'rows' -> 0 ->> 'email' <> 'cust_busy@example.com' then raise exception 'FAIL: case-insensitive search'; end if;
  -- "_" and "%" are literal, not wildcards.
  j := public.ops_users_page(p_search => '100%_x');
  if (j ->> 'total')::int <> 1 then raise exception 'FAIL: wildcard escaping (got %)', j ->> 'total'; end if;
  j := public.ops_users_page(p_search => 'zero scans');
  if (j ->> 'total')::int <> 1 then raise exception 'FAIL: name search'; end if;
  j := public.ops_users_page(p_search => 'cust_', p_plan => 'monthly');
  if (j ->> 'total')::int <> 1 then raise exception 'FAIL: plan filter'; end if;
  j := public.ops_users_page(p_search => 'cust_', p_source => 'google');
  if (j ->> 'total')::int <> 1 then raise exception 'FAIL: source filter'; end if;
  j := public.ops_users_page(p_search => 'cust_', p_subscription_status => 'none');
  if (j ->> 'total')::int <> 4 then raise exception 'FAIL: no-subscription filter'; end if;
  j := public.ops_users_page(p_search => 'cust_', p_sort => 'scans_used', p_dir => 'desc', p_limit => 2);
  if jsonb_array_length(j -> 'rows') <> 2 or j -> 'rows' -> 0 ->> 'email' <> 'cust_busy@example.com' or (j ->> 'total')::int <> 4 then raise exception 'FAIL: sort + limit'; end if;
  j := public.ops_users_page(p_search => 'cust_', p_sort => 'email', p_dir => 'asc', p_limit => 1, p_offset => 1);
  if j -> 'rows' -> 0 ->> 'email' <> 'cust_busy@example.com' then raise exception 'FAIL: offset paging (got %)', j -> 'rows' -> 0 ->> 'email'; end if;
  j := public.ops_users_page(p_search => 'cust_', p_rules => '{"type":"group","op":"and","conditions":[{"type":"fact","field":"scans_used","operator":"gte","value":10}]}');
  if (j ->> 'total')::int <> 1 then raise exception 'FAIL: rules filter'; end if;
  j := public.ops_users_page(p_search => 'cust_', p_signup_from => now() - interval '4 days', p_signup_to => now() - interval '1 day');
  if (j ->> 'total')::int <> 1 then raise exception 'FAIL: signup date filter'; end if;
  -- Hostile input is just text.
  j := public.ops_users_page(p_search => ''' or 1=1; drop table public.events; --');
  if (j ->> 'total')::int <> 0 then raise exception 'FAIL: search injection'; end if;
  j := public.ops_users_page(p_sort => 'email; drop table public.events', p_dir => 'asc; drop table x');
  if j ->> 'total' is null then raise exception 'FAIL: bad sort should fall back'; end if;
  perform 1 from public.events limit 1;
  begin
    perform public.ops_users_page(p_rules => '{"type":"fact","field":"nope","operator":"eq","value":1}');
    raise exception 'FAIL: bad rules accepted';
  exception when invalid_parameter_value then null;
  end;
  raise notice 'PASS: ops_users_page filters, sorts, pages and resists injection';
end $$;

-- AI usage by feature: counts and cost only.
do $$
declare v record;
begin
  select * into v from public.ops_user_ai_usage('cccccccc-0000-0000-0000-000000000002') where feature = 'photo';
  if v.requests <> 12 or v.successes <> 12 or v.cost_usd <> 0.24 then raise exception 'FAIL: ai usage photo'; end if;
  select * into v from public.ops_user_ai_usage('cccccccc-0000-0000-0000-000000000002') where feature = 'label';
  if v.errors <> 1 then raise exception 'FAIL: ai usage errors'; end if;
  raise notice 'PASS: ops_user_ai_usage';
end $$;

-- Support replies cascade with the message and are server-only.
insert into public.support_messages (id, user_id, body) values ('dddddddd-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'How do I scan a label?');
insert into public.support_replies (message_id, user_id, body, delivery, email_status) values ('dddddddd-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'Tap the label tab.', 'note', 'not_configured');

set role authenticated;
do $$ begin perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000001","role":"authenticated"}', false); end $$;
do $$
declare v integer;
begin
  begin
    v := null;
    select 1 into v from public.support_replies limit 1;
    if v is not null then raise exception 'FAIL: authenticated can read support_replies'; end if;
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ops_users_page();
    raise exception 'FAIL: authenticated can call ops_users_page';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ops_saved_segment_counts();
    raise exception 'FAIL: authenticated can call ops_saved_segment_counts';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ops_user_ai_usage('cccccccc-0000-0000-0000-000000000001');
    raise exception 'FAIL: authenticated can call ops_user_ai_usage';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS: customers tables and functions are service-role only';
end $$;
reset role;

delete from public.support_messages where id = 'dddddddd-0000-0000-0000-000000000001';
do $$ begin
  if exists (select 1 from public.support_replies where message_id = 'dddddddd-0000-0000-0000-000000000001') then
    raise exception 'FAIL: replies should cascade with their message';
  end if;
  raise notice 'PASS: support replies cascade';
end $$;

delete from auth.users where id in ('cccccccc-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000003', 'cccccccc-0000-0000-0000-000000000004');
do $$ begin perform public.ops_refresh_user_facts(); end $$;
