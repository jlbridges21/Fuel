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
