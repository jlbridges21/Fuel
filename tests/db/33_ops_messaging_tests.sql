-- Admin platform messaging: seeds, frequency-cap counts, broadcast estimates, stats, lockdown.
\set ON_ERROR_STOP on
\set QUIET on

-- The migration applies cleanly a second time (seeds don't duplicate).
\ir ../../supabase/migrations/20261214000005_ops_messaging.sql

do $$
declare k text;
begin
  foreach k in array array['tpl_first_scan', 'tpl_on_a_roll', 'tpl_three_tips', 'tpl_10_left', 'tpl_limit_reached', 'tpl_annual_value',
    'tpl_winback_inactive', 'tpl_billing_issue_1', 'tpl_billing_issue_2', 'tpl_cancel_survey', 'tpl_welcome_paid'] loop
    if (select count(*) from public.email_templates where seed_key = k) <> 1 then raise exception 'FAIL: seed template % missing or duplicated', k; end if;
  end loop;
  if (select category from public.email_templates where seed_key = 'tpl_billing_issue_1') <> 'transactional' then raise exception 'FAIL: billing template must be transactional'; end if;
  if (select category from public.email_templates where seed_key = 'tpl_first_scan') <> 'marketing' then raise exception 'FAIL: nurture template must be marketing'; end if;
  if not exists (select 1 from public.email_templates where seed_key = 'tpl_cancel_survey' and blocks::text like '%{{cancel_survey_url}}%') then
    raise exception 'FAIL: cancel survey template needs the survey link';
  end if;
  if exists (select 1 from public.email_templates where seed_key like 'tpl_%' and jsonb_array_length(blocks) = 0) then raise exception 'FAIL: empty seed template'; end if;
  raise notice 'PASS: seeded email templates exist exactly once';
end $$;

insert into auth.users (id, email, email_confirmed_at) values
  ('c3c3c3c3-0000-0000-0000-000000000001', 'msg1@example.com', now()),
  ('c3c3c3c3-0000-0000-0000-000000000002', 'msg2@example.com', now()),
  ('c3c3c3c3-0000-0000-0000-000000000003', 'msg3@example.com', now()),
  ('c3c3c3c3-0000-0000-0000-000000000004', 'msg4@example.com', now()),
  ('c3c3c3c3-0000-0000-0000-000000000005', 'msg5@example.com', now());
update public.profiles set trial_scan_limit = 777 where id::text like 'c3c3c3c3-%';
update public.profiles set status = 'disabled' where id = 'c3c3c3c3-0000-0000-0000-000000000005';
insert into public.email_suppressions (email, user_id, reason) values ('msg2@example.com', 'c3c3c3c3-0000-0000-0000-000000000002', 'bounce');
insert into public.email_preferences (user_id, marketing_opt_in, source) values ('c3c3c3c3-0000-0000-0000-000000000003', false, 'link');
-- m4 got 3 marketing emails this week (one skipped and one failed don't count), plus one 10 days ago.
insert into public.message_log (user_id, channel, category, status, created_at, sent_at, delivered_at, opened_at, clicked_at) values
  ('c3c3c3c3-0000-0000-0000-000000000004', 'email', 'marketing', 'clicked', now() - interval '2 days', now() - interval '2 days', now() - interval '2 days', now() - interval '2 days', now() - interval '2 days'),
  ('c3c3c3c3-0000-0000-0000-000000000004', 'email', 'marketing', 'delivered', now() - interval '1 day', now() - interval '1 day', now() - interval '1 day', null, null),
  ('c3c3c3c3-0000-0000-0000-000000000004', 'email', 'marketing', 'sent', now() - interval '1 hour', now() - interval '1 hour', null, null, null),
  ('c3c3c3c3-0000-0000-0000-000000000004', 'email', 'marketing', 'skipped', now() - interval '1 hour', null, null, null, null),
  ('c3c3c3c3-0000-0000-0000-000000000004', 'email', 'marketing', 'failed', now() - interval '1 hour', null, null, null, null),
  ('c3c3c3c3-0000-0000-0000-000000000004', 'email', 'transactional', 'sent', now() - interval '1 hour', now() - interval '1 hour', null, null, null),
  ('c3c3c3c3-0000-0000-0000-000000000004', 'email', 'marketing', 'sent', now() - interval '10 days', now() - interval '10 days', null, null, null);
do $$ begin perform public.ops_refresh_user_facts(); end $$;

do $$
declare r record;
begin
  select * into r from public.ops_marketing_sent_count('c3c3c3c3-0000-0000-0000-000000000004', 'email', now() - interval '7 days');
  if r.n <> 3 then raise exception 'FAIL: marketing sent count (got %)', r.n; end if;
  if r.oldest > now() - interval '47 hours' then raise exception 'FAIL: oldest counted message'; end if;
  select * into r from public.ops_marketing_sent_count('c3c3c3c3-0000-0000-0000-000000000004', 'push', now() - interval '7 days');
  if r.n <> 0 then raise exception 'FAIL: push count should be 0'; end if;
  raise notice 'PASS: frequency-cap count ignores skipped, failed, transactional and old messages';
end $$;

do $$
declare r record; rules jsonb := '{"type":"group","op":"and","conditions":[{"type":"fact","field":"trial_scan_limit","operator":"eq","value":777}]}';
begin
  select * into r from public.ops_broadcast_estimate(rules, 'email', 'marketing', true, 3);
  if r.segment_total <> 5 then raise exception 'FAIL: segment total (got %)', r.segment_total; end if;
  if r.disabled <> 1 or r.suppressed <> 1 or r.unsubscribed <> 1 or r.capped <> 1 or r.recipients <> 1 then
    raise exception 'FAIL: email marketing estimate %', row_to_json(r);
  end if;
  select * into r from public.ops_broadcast_estimate(rules, 'email', 'marketing', false, 3);
  if r.capped <> 0 or r.recipients <> 2 then raise exception 'FAIL: caps off estimate %', row_to_json(r); end if;
  select * into r from public.ops_broadcast_estimate(rules, 'email', 'transactional', true, 3);
  -- Transactional ignores unsubscribe and caps but still respects suppression and disabled accounts.
  if r.unsubscribed <> 0 or r.capped <> 0 or r.suppressed <> 1 or r.recipients <> 3 then raise exception 'FAIL: transactional estimate %', row_to_json(r); end if;
  select * into r from public.ops_broadcast_estimate(rules, 'push', 'marketing', true, 1);
  if r.no_push <> 4 or r.recipients <> 0 then raise exception 'FAIL: push estimate %', row_to_json(r); end if;
  begin
    perform public.ops_broadcast_estimate(rules, 'sms', 'marketing', true, 3);
    raise exception 'FAIL: unknown channel accepted';
  exception when invalid_parameter_value then null;
  end;
  raise notice 'PASS: broadcast estimate counts exclusions with the right precedence';
end $$;

do $$
declare r record;
begin
  select * into r from public.ops_message_stats(now() - interval '7 days', now() + interval '1 minute') where kind = 'total' and channel = 'email';
  if r.total <> 6 or r.sent <> 4 or r.delivered <> 2 or r.opened <> 1 or r.clicked <> 1 or r.failed <> 1 or r.skipped <> 1 then
    raise exception 'FAIL: message stats %', row_to_json(r);
  end if;
  if exists (select 1 from public.ops_message_stats(now() - interval '7 days', now()) where kind = 'flow') then raise exception 'FAIL: phantom flow stats'; end if;
  raise notice 'PASS: message stats aggregate the delivery funnel';
end $$;

-- Messaging functions are service-role only.
set role authenticated;
do $$
begin
  begin
    perform public.ops_marketing_sent_count('c3c3c3c3-0000-0000-0000-000000000004', 'email', now());
    raise exception 'FAIL: authenticated can call ops_marketing_sent_count';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ops_message_stats(now() - interval '1 day', now());
    raise exception 'FAIL: authenticated can call ops_message_stats';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ops_broadcast_estimate('{"type":"group","op":"and","conditions":[]}', 'email', 'marketing', true, 3);
    raise exception 'FAIL: authenticated can call ops_broadcast_estimate';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS: messaging functions are service-role only';
end $$;
reset role;

delete from public.message_log where user_id::text like 'c3c3c3c3-%';
delete from public.email_suppressions where email in ('msg2@example.com');
delete from auth.users where id::text like 'c3c3c3c3-%';
