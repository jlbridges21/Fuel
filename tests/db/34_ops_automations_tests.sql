-- Automations: seeded flows, claim leases, sweep triggers, stats, lockdown.
\set ON_ERROR_STOP on
\set QUIET on

-- The migration applies cleanly a second time (seeds are not duplicated).
\ir ../../supabase/migrations/20261214000006_ops_automations.sql

do $$
declare n integer; r record;
begin
  select count(*) into n from public.automation_flows where seed_key in (
    'flow_trial_nurture', 'flow_trial_warning', 'flow_trial_reached', 'flow_winback_inactive',
    'flow_billing_issue', 'flow_cancel_winback', 'flow_welcome_paid');
  if n <> 7 then raise exception 'FAIL: expected 7 seeded flows, got %', n; end if;
  for r in
    select f.seed_key, f.status, f.graph, f.settings, v.version, v.graph as vgraph
    from public.automation_flows f
    left join public.automation_flow_versions v on v.id = f.published_version_id
    where f.seed_key like 'flow_%'
  loop
    if r.status <> 'paused' then raise exception 'FAIL: % should be paused (is %)', r.seed_key, r.status; end if;
    if r.version is distinct from 1 then raise exception 'FAIL: % should have published version 1', r.seed_key; end if;
    if r.vgraph is distinct from r.graph then raise exception 'FAIL: % draft and version 1 differ', r.seed_key; end if;
    if (select count(*) from jsonb_array_elements(r.graph -> 'nodes') x where x ->> 'type' = 'trigger') <> 1 then
      raise exception 'FAIL: % needs exactly one trigger', r.seed_key;
    end if;
    if (select count(*) from jsonb_array_elements(r.graph -> 'nodes') x where x ->> 'type' = 'exit') < 1 then
      raise exception 'FAIL: % needs an exit', r.seed_key;
    end if;
    -- When the messaging templates exist, every reference is resolved to a real id.
    if exists (select 1 from public.email_templates where seed_key is not null) then
      if position('"seed:' in r.graph::text) > 0 then raise exception 'FAIL: % has unresolved template refs', r.seed_key; end if;
      if exists (
        select 1 from jsonb_array_elements(r.graph -> 'nodes') x
        where x ->> 'type' = 'send_email'
          and not exists (select 1 from public.email_templates t where t.id::text = x #>> '{data,template_id}')
      ) then raise exception 'FAIL: % references a missing template', r.seed_key; end if;
    end if;
  end loop;
  if (select (settings ->> 'apply_caps')::boolean from public.automation_flows where seed_key = 'flow_billing_issue') then
    raise exception 'FAIL: billing flow must not apply marketing caps';
  end if;
  if not (select (settings ->> 'apply_caps')::boolean from public.automation_flows where seed_key = 'flow_trial_nurture') then
    raise exception 'FAIL: trial nurture must apply marketing caps';
  end if;
  if (select settings #>> '{goal,event}' from public.automation_flows where seed_key = 'flow_billing_issue') <> 'subscription_renewed' then
    raise exception 'FAIL: billing goal';
  end if;
  raise notice 'PASS: seven seeded flows exist, paused, with a valid published version 1';
end $$;

-- Users for the engine checks.
insert into auth.users (id, email, email_confirmed_at) values
  ('a7a7a7a7-0000-0000-0000-000000000001', 'auto1@example.com', now()),
  ('a7a7a7a7-0000-0000-0000-000000000002', 'auto2@example.com', now()),
  ('a7a7a7a7-0000-0000-0000-000000000003', 'auto3@example.com', now());
update public.profiles set created_at = now() - interval '5 days' where id = 'a7a7a7a7-0000-0000-0000-000000000001';
update public.profiles set created_at = now() - interval '60 days' where id = 'a7a7a7a7-0000-0000-0000-000000000002';

-- Claim: only due enrollments of ACTIVE flows; the lease moves next_run_at so a second claim gets nothing.
do $$
declare
  v_flow uuid; v_ver uuid; v_paused uuid; v_pver uuid; n integer; v_next timestamptz; v_id uuid;
begin
  select id, published_version_id into v_flow, v_ver from public.automation_flows where seed_key = 'flow_trial_warning';
  select id, published_version_id into v_paused, v_pver from public.automation_flows where seed_key = 'flow_welcome_paid';
  update public.automation_flows set status = 'active' where id = v_flow;
  insert into public.automation_enrollments (flow_id, version_id, user_id, current_node, next_run_at)
  values (v_flow, v_ver, 'a7a7a7a7-0000-0000-0000-000000000001', 'trigger', now() - interval '1 minute')
  returning id into v_id;
  insert into public.automation_enrollments (flow_id, version_id, user_id, current_node, next_run_at)
  values (v_paused, v_pver, 'a7a7a7a7-0000-0000-0000-000000000001', 'trigger', now() - interval '1 minute');
  insert into public.automation_enrollments (flow_id, version_id, user_id, current_node, next_run_at)
  values (v_flow, v_ver, 'a7a7a7a7-0000-0000-0000-000000000002', 'trigger', now() + interval '1 hour');

  select count(*) into n from public.ops_claim_due_enrollments(10, 120);
  if n <> 1 then raise exception 'FAIL: claim should return 1 due enrollment of an active flow (got %)', n; end if;
  select next_run_at into v_next from public.automation_enrollments where id = v_id;
  if v_next < now() + interval '100 seconds' then raise exception 'FAIL: claim did not extend the lease'; end if;
  select count(*) into n from public.ops_claim_due_enrollments(10, 120);
  if n <> 0 then raise exception 'FAIL: a leased enrollment was claimed twice'; end if;

  -- One active enrollment per user per flow.
  begin
    insert into public.automation_enrollments (flow_id, version_id, user_id, current_node, next_run_at)
    values (v_flow, v_ver, 'a7a7a7a7-0000-0000-0000-000000000001', 'trigger', now());
    raise exception 'FAIL: second active enrollment allowed';
  exception when unique_violation then null;
  end;

  -- Step runs are idempotent per (enrollment, node, attempt).
  insert into public.automation_step_runs (enrollment_id, flow_id, node_id, attempt, outcome) values (v_id, v_flow, 'email_10_left', 1, 'sent');
  insert into public.automation_step_runs (enrollment_id, flow_id, node_id, attempt, outcome) values (v_id, v_flow, 'email_10_left', 1, 'sent')
  on conflict (enrollment_id, node_id, attempt) do nothing;
  if (select count(*) from public.automation_step_runs where enrollment_id = v_id) <> 1 then raise exception 'FAIL: step run duplicated'; end if;
  update public.automation_enrollments set status = 'goal_met', current_node = 'email_10_left' where id = v_id;

  if (public.ops_automation_flow_stats(v_flow) #>> '{totals,goal_met}')::int <> 1 then raise exception 'FAIL: flow stats goal_met'; end if;
  if (public.ops_automation_flow_stats(v_flow) #>> '{passed,email_10_left}')::int <> 1 then raise exception 'FAIL: flow stats passed'; end if;
  if (select entered from public.ops_automation_list_stats(now() - interval '1 day', now() + interval '1 day') where flow_id = v_flow) <> 2 then
    raise exception 'FAIL: list stats entered';
  end if;
  update public.automation_flows set status = 'paused' where id = v_flow;
  raise notice 'PASS: claim leases, one-active-enrollment, idempotent step runs, stats';
end $$;

-- Sweep triggers.
do $$
declare v_flow uuid; n integer; v_seg uuid; v_sflow uuid; v_sver uuid;
begin
  -- Inactivity (no app_opened for 3 days): user 1 signed up 5 days ago, never opened → candidate.
  -- User 2 drifted away 60 days ago → outside the "recently inactive" window. User 3 is brand new.
  select id into v_flow from public.automation_flows where seed_key = 'flow_winback_inactive';
  if exists (select 1 from public.ops_automation_sweep_candidates(v_flow, 50)) then raise exception 'FAIL: paused flow swept'; end if;
  update public.automation_flows set status = 'active' where id = v_flow;
  select count(*) into n from public.ops_automation_sweep_candidates(v_flow, 50) c where c.user_id::text like 'a7a7a7a7%';
  if n <> 1 or not exists (select 1 from public.ops_automation_sweep_candidates(v_flow, 50) c where c.user_id = 'a7a7a7a7-0000-0000-0000-000000000001') then
    raise exception 'FAIL: inactivity sweep (got %)', n;
  end if;
  insert into public.events (user_id, name) values ('a7a7a7a7-0000-0000-0000-000000000001', 'app_opened');
  if exists (select 1 from public.ops_automation_sweep_candidates(v_flow, 50) c where c.user_id = 'a7a7a7a7-0000-0000-0000-000000000001') then
    raise exception 'FAIL: active user swept as inactive';
  end if;
  update public.automation_flows set status = 'paused' where id = v_flow;

  -- Segment entered: first sweep records a baseline (nobody enrolls); later entrants are returned once.
  insert into public.saved_segments (name, rules) values ('auto test: 1+ scans', '{"type":"group","op":"and","conditions":[{"type":"fact","field":"scans_used","operator":"gte","value":1}]}')
  returning id into v_seg;
  insert into public.automation_flows (name, status, graph, settings) values ('auto test segment', 'active', '{}'::jsonb, '{}'::jsonb) returning id into v_sflow;
  insert into public.automation_flow_versions (flow_id, version, graph, settings)
  values (v_sflow, 1, jsonb_build_object('nodes', jsonb_build_array(jsonb_build_object('id', 'trigger', 'type', 'trigger', 'position', '{"x":0,"y":0}'::jsonb, 'data', jsonb_build_object('kind', 'segment_entered', 'segment_id', v_seg))), 'edges', '[]'::jsonb), '{"reentry":{"mode":"once"}}'::jsonb)
  returning id into v_sver;
  update public.automation_flows set published_version_id = v_sver where id = v_sflow;
  insert into public.ai_usage_logs (user_id, request_id, feature, provider, model, status, estimated_cost_usd)
  values ('a7a7a7a7-0000-0000-0000-000000000002', gen_random_uuid(), 'photo', 'openai', 'test', 'success', 0.01);
  perform public.ops_refresh_user_facts();
  select count(*) into n from public.ops_automation_sweep_candidates(v_sflow, 50);
  if n <> 0 then raise exception 'FAIL: first segment sweep should only record a baseline (got %)', n; end if;
  insert into public.ai_usage_logs (user_id, request_id, feature, provider, model, status, estimated_cost_usd)
  values ('a7a7a7a7-0000-0000-0000-000000000003', gen_random_uuid(), 'photo', 'openai', 'test', 'success', 0.01);
  perform public.ops_refresh_user_facts();
  if not exists (select 1 from public.ops_automation_sweep_candidates(v_sflow, 50) c where c.user_id = 'a7a7a7a7-0000-0000-0000-000000000003') then
    raise exception 'FAIL: new segment entrant not returned';
  end if;
  if exists (select 1 from public.ops_automation_sweep_candidates(v_sflow, 50)) then raise exception 'FAIL: entrant returned twice'; end if;
  delete from public.automation_flows where id = v_sflow;
  delete from public.saved_segments where id = v_seg;
  raise notice 'PASS: inactivity and segment-entered sweeps';
end $$;

-- Service role only.
set role authenticated;
do $$ begin
  begin
    perform public.ops_automation_flow_stats(gen_random_uuid());
    raise exception 'FAIL: authenticated can call automation stats';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.ops_claim_due_enrollments(1, 1);
    raise exception 'FAIL: authenticated can claim enrollments';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.automation_segment_members limit 1;
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS: automation functions are service-role only';
end $$;
reset role;

delete from public.automation_enrollments where user_id::text like 'a7a7a7a7%';
delete from auth.users where id::text like 'a7a7a7a7%';
