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
