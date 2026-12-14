-- Admin platform: idempotency, lockdown, segment SQL safety, auto events.
\set ON_ERROR_STOP on
\set QUIET on

-- The migration applies cleanly a second time.
\ir ../../supabase/migrations/20261214000001_admin_platform.sql

insert into auth.users (id, email, email_confirmed_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'trial0@example.com', now()),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'trial12@example.com', now()),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'staffer@example.com', now());
update public.profiles set role = 'staff' where id = 'aaaaaaaa-0000-0000-0000-000000000003';

do $$ begin
  if (select count(*) from public.events where name = 'signed_up' and user_id = 'aaaaaaaa-0000-0000-0000-000000000001') <> 1 then
    raise exception 'FAIL: signed_up event not recorded on profile creation';
  end if;
  update public.profiles set onboarding_completed = true where id = 'aaaaaaaa-0000-0000-0000-000000000001';
  update public.profiles set onboarding_completed = false where id = 'aaaaaaaa-0000-0000-0000-000000000001';
  update public.profiles set onboarding_completed = true where id = 'aaaaaaaa-0000-0000-0000-000000000001';
  if (select count(*) from public.events where name = 'onboarding_completed' and user_id = 'aaaaaaaa-0000-0000-0000-000000000001') <> 1 then
    raise exception 'FAIL: onboarding_completed should be recorded exactly once';
  end if;
  raise notice 'PASS: signed_up and onboarding_completed events are automatic and deduplicated';
end $$;

-- 12 scans for the second user.
insert into public.ai_usage_logs (user_id, request_id, feature, provider, model, status, estimated_cost_usd)
select 'aaaaaaaa-0000-0000-0000-000000000002', gen_random_uuid(), 'photo', 'openai', 'test', 'success', 0.01
from generate_series(1, 12);
do $$ begin perform public.ops_refresh_user_facts(); end $$;

do $$
declare n bigint;
begin
  if (select scans_used from public.user_facts where user_id = 'aaaaaaaa-0000-0000-0000-000000000002') <> 12 then
    raise exception 'FAIL: user_facts scans_used';
  end if;
  if (select scans_remaining from public.user_facts_for('aaaaaaaa-0000-0000-0000-000000000002')) <> 38 then
    raise exception 'FAIL: user_facts_for scans_remaining';
  end if;
  n := public.ops_segment_count('{"type":"group","op":"and","conditions":[{"type":"fact","field":"plan","operator":"eq","value":"trial"},{"type":"fact","field":"scans_used","operator":"gte","value":10}]}');
  if n <> 1 then raise exception 'FAIL: segment count (got %)', n; end if;
  n := public.ops_segment_count('{"type":"group","op":"and","conditions":[{"type":"event","event":"signed_up","operator":"did","within_days":1}]}');
  if n < 3 then raise exception 'FAIL: event condition (got %)', n; end if;
  if not public.ops_user_matches('aaaaaaaa-0000-0000-0000-000000000001', '{"type":"fact","field":"scans_used","operator":"eq","value":0}') then
    raise exception 'FAIL: ops_user_matches';
  end if;
  raise notice 'PASS: user facts and segment rules evaluate correctly';
end $$;

-- Injection attempts are rejected or neutralised.
do $$
declare n bigint;
begin
  begin
    perform public.ops_segment_count('{"type":"fact","field":"plan; drop table public.events; --","operator":"eq","value":"x"}');
    raise exception 'FAIL: unknown field accepted';
  exception when invalid_parameter_value then null;
  end;
  n := public.ops_segment_count('{"type":"fact","field":"email","operator":"eq","value":"x'' or ''1''=''1"}');
  if n <> 0 then raise exception 'FAIL: quoted value escaped its literal'; end if;
  begin
    perform public.ops_segment_count('{"type":"fact","field":"scans_used","operator":"gt","value":"1) or (true"}');
    raise exception 'FAIL: non-numeric number accepted';
  exception when invalid_text_representation then null;
  end;
  begin
    perform public.ops_segment_count('{"type":"event","event":"x''; drop table x; --","operator":"did"}');
    raise exception 'FAIL: bad event name accepted';
  exception when invalid_parameter_value then null;
  end;
  if (select count(*) from public.events) = 0 then raise exception 'FAIL: events table damaged'; end if;
  raise notice 'PASS: segment SQL rejects injection';
end $$;

-- Everything new is server-only.
set role authenticated;
do $$ begin perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000003","role":"authenticated"}', false); end $$;
do $$
declare t text; v integer;
begin
  foreach t in array array['events', 'admin_audit_log', 'user_attribution', 'marketing_spend', 'revenuecat_events', 'subscriptions',
    'revenue_transactions', 'email_templates', 'email_preferences', 'email_suppressions', 'automation_flows', 'automation_flow_versions',
    'automation_enrollments', 'automation_step_runs', 'broadcasts', 'message_log', 'saved_segments', 'admin_notification_settings', 'ops_state'] loop
    begin
      -- RLS with no policy returns zero rows rather than an error.
      v := null;
      execute format('select 1 from public.%I limit 1', t) into v;
      if v is not null then raise exception 'FAIL: authenticated can read %', t; end if;
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    perform 1 from public.user_facts limit 1;
    raise exception 'FAIL: authenticated can read user_facts';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ops_segment_count('{"type":"group","op":"and","conditions":[]}');
    raise exception 'FAIL: authenticated can call ops functions';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.events (user_id, name) values ('aaaaaaaa-0000-0000-0000-000000000003', 'app_opened');
    raise exception 'FAIL: authenticated inserted an event directly';
  exception when insufficient_privilege then null;
  end;
  if not public.is_staff_or_owner() then raise exception 'FAIL: staff helper'; end if;
  if public.is_owner() then raise exception 'FAIL: staff is not an owner'; end if;
  raise notice 'PASS: admin platform tables and functions are service-role only';
end $$;
reset role;

delete from auth.users where id in ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000003');
