-- =============================================================================
-- Admin platform: customers module (Users list, User 360, saved segments,
-- support inbox). Additive and idempotent. Run AFTER 20261214000001_admin_platform.sql.
-- Aggregates only: nothing here reads what anyone ate, weighed or photographed.
-- =============================================================================

-- 1. Support replies -------------------------------------------------------------------
-- A staff reply to a support message. Sent to the user by email when Resend is
-- configured (logged in message_log, category 'admin'); otherwise kept as an
-- internal note the team can follow up on.
create table if not exists public.support_replies (
  id              uuid primary key default gen_random_uuid(),
  message_id      uuid not null references public.support_messages (id) on delete cascade,
  user_id         uuid references public.profiles (id) on delete cascade,
  author_id       uuid references public.profiles (id) on delete set null,
  author_email    text check (author_email is null or char_length(author_email) <= 320),
  body            text not null check (char_length(body) between 1 and 5000),
  delivery        text not null default 'note' check (delivery in ('email', 'note')),
  email_status    text check (email_status is null or email_status in ('sent', 'failed', 'not_configured', 'suppressed', 'no_email')),
  message_log_id  uuid references public.message_log (id) on delete set null,
  created_at      timestamptz not null default now()
);
alter table public.support_replies enable row level security;
create index if not exists support_replies_message on public.support_replies (message_id, created_at);
create index if not exists support_replies_user on public.support_replies (user_id, created_at desc);

-- Users list filters.
create index if not exists user_facts_created on public.user_facts (created_at desc);

-- 2. Users list: filtered, sorted, paged, with a total -----------------------------------
-- Every value is quoted with %L, the sort column is whitelisted, rules compile
-- through ops_rule_sql. Returns {"total": n, "rows": [user_facts rows]}.
create or replace function public.ops_users_page(
  p_search text default null,
  p_plan text default null,
  p_subscription_status text default null,
  p_rules jsonb default null,
  p_signup_from timestamptz default null,
  p_signup_to timestamptz default null,
  p_source text default null,
  p_sort text default 'created_at',
  p_dir text default 'desc',
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_where text := 'true';
  v_pat text;
  v_sort text;
  v_dir text := case when lower(coalesce(p_dir, 'desc')) = 'asc' then 'asc' else 'desc' end;
  v_total bigint;
  v_rows jsonb;
begin
  if p_search is not null and btrim(p_search) <> '' then
    v_pat := '%' || replace(replace(replace(left(btrim(p_search), 200), '\', '\\'), '%', '\%'), '_', '\_') || '%';
    v_where := v_where || format(' and (f.email ilike %L or f.display_name ilike %L)', v_pat, v_pat);
  end if;
  if p_plan is not null and p_plan <> '' then
    v_where := v_where || format(' and f.plan = %L', p_plan);
  end if;
  if p_subscription_status is not null and p_subscription_status <> '' then
    if p_subscription_status = 'none' then
      v_where := v_where || ' and f.subscription_status is null';
    else
      v_where := v_where || format(' and f.subscription_status = %L', p_subscription_status);
    end if;
  end if;
  if p_source is not null and p_source <> '' then
    if p_source = 'unknown' then
      v_where := v_where || ' and f.attribution_source is null';
    else
      v_where := v_where || format(' and f.attribution_source = %L', p_source);
    end if;
  end if;
  if p_signup_from is not null then v_where := v_where || format(' and f.created_at >= %L::timestamptz', p_signup_from); end if;
  if p_signup_to is not null then v_where := v_where || format(' and f.created_at < %L::timestamptz', p_signup_to); end if;
  if p_rules is not null then v_where := v_where || ' and ' || public.ops_rule_sql(p_rules); end if;

  v_sort := case p_sort
    when 'email' then 'email' when 'display_name' then 'display_name' when 'plan' then 'plan'
    when 'subscription_status' then 'subscription_status' when 'scans_used' then 'scans_used'
    when 'scans_remaining' then 'scans_remaining' when 'last_active_at' then 'last_active_at'
    when 'mrr_usd' then 'mrr_usd' when 'ltv_usd' then 'ltv_usd' when 'ai_cost_usd_total' then 'ai_cost_usd_total'
    when 'meals_logged_7d' then 'meals_logged_7d' when 'attribution_source' then 'attribution_source'
    else 'created_at' end;

  execute format('select count(*) from public.user_facts f where %s', v_where) into v_total;
  execute format(
    'select coalesce(jsonb_agg(to_jsonb(x) - ''_rn'' order by x._rn), ''[]''::jsonb) from ('
    || 'select f.*, row_number() over (order by f.%I %s nulls last, f.user_id) as _rn '
    || 'from public.user_facts f where %s order by _rn limit %s offset %s) x',
    v_sort, v_dir, v_where, least(greatest(coalesce(p_limit, 50), 1), 1000), greatest(coalesce(p_offset, 0), 0)
  ) into v_rows;
  return jsonb_build_object('total', v_total, 'rows', v_rows);
end $$;

-- 3. Live member counts for every saved segment (one bad rule doesn't break the list).
create or replace function public.ops_saved_segment_counts()
returns table (segment_id uuid, member_count bigint, error text)
language plpgsql stable security definer set search_path = public as $$
declare s record;
begin
  for s in select id, rules from public.saved_segments order by name loop
    segment_id := s.id;
    begin
      member_count := public.ops_segment_count(s.rules);
      error := null;
    exception when others then
      member_count := null;
      error := left(sqlerrm, 200);
    end;
    return next;
  end loop;
end $$;

-- 4. One user's AI usage by feature (counts and cost only).
create or replace function public.ops_user_ai_usage(p_user uuid)
returns table (feature text, requests bigint, successes bigint, errors bigint, cost_usd numeric, last_at timestamptz)
language sql stable security definer set search_path = public as $$
  select l.feature::text,
         count(*),
         count(*) filter (where l.status = 'success'),
         count(*) filter (where l.status = 'error'),
         coalesce(sum(l.estimated_cost_usd), 0),
         max(l.created_at)
  from public.ai_usage_logs l
  where l.user_id = p_user
  group by l.feature
  order by count(*) desc
$$;

-- 5. Seeded saved segments (editable; never overwritten on re-run) -----------------------
insert into public.saved_segments (name, description, rules, seed_key) values
  ('Trial — 0 scans after 2+ days',
   'On the free trial, signed up at least 2 days ago and has not scanned anything yet.',
   '{"type":"group","op":"and","conditions":[{"type":"fact","field":"plan","operator":"eq","value":"trial"},{"type":"fact","field":"scans_used","operator":"eq","value":0},{"type":"fact","field":"days_since_signup","operator":"gte","value":2}]}',
   'trial_zero_scans'),
  ('Trial — 10+ scans',
   'On the free trial with 10 or more scans used: engaged, a good upgrade audience.',
   '{"type":"group","op":"and","conditions":[{"type":"fact","field":"plan","operator":"eq","value":"trial"},{"type":"fact","field":"scans_used","operator":"gte","value":10}]}',
   'trial_10_plus'),
  ('Trial — hit limit, not paid',
   'On the free trial with no scans remaining (used every trial scan) and still not paying.',
   '{"type":"group","op":"and","conditions":[{"type":"fact","field":"plan","operator":"eq","value":"trial"},{"type":"fact","field":"scans_remaining","operator":"eq","value":0}]}',
   'trial_hit_limit'),
  ('Paying — monthly',
   'On the monthly plan (kept in sync with RevenueCat).',
   '{"type":"group","op":"and","conditions":[{"type":"fact","field":"plan","operator":"eq","value":"monthly"}]}',
   'paying_monthly'),
  ('Paying — annual',
   'On the annual plan (kept in sync with RevenueCat).',
   '{"type":"group","op":"and","conditions":[{"type":"fact","field":"plan","operator":"eq","value":"annual"}]}',
   'paying_annual'),
  ('Billing issue',
   'Latest subscription has a billing problem or is in the store''s grace period.',
   '{"type":"group","op":"and","conditions":[{"type":"fact","field":"subscription_status","operator":"in","value":["billing_issue","in_grace"]}]}',
   'billing_issue'),
  ('Churned in last 30 days',
   'Subscription expired or was refunded, and the expiry or refund happened in the last 30 days.',
   '{"type":"group","op":"and","conditions":[{"type":"fact","field":"subscription_status","operator":"in","value":["expired","refunded"]},{"type":"group","op":"or","conditions":[{"type":"event","event":"subscription_expired","operator":"did","within_days":30},{"type":"event","event":"refunded","operator":"did","within_days":30}]}]}',
   'churned_30d'),
  ('Inactive 7+ days',
   'Active account with no app open, scan or meal logged for 7+ days (or never active and signed up 7+ days ago).',
   '{"type":"group","op":"and","conditions":[{"type":"fact","field":"status","operator":"eq","value":"active"},{"type":"group","op":"or","conditions":[{"type":"fact","field":"days_since_last_active","operator":"gte","value":7},{"type":"group","op":"and","conditions":[{"type":"fact","field":"last_active_at","operator":"is_not_set"},{"type":"fact","field":"days_since_signup","operator":"gte","value":7}]}]}]}',
   'inactive_7d')
on conflict (seed_key) do nothing;

-- 6. Lock down: service role only -----------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.ops_users_page(text, text, text, jsonb, timestamptz, timestamptz, text, text, text, integer, integer)',
    'public.ops_saved_segment_counts()',
    'public.ops_user_ai_usage(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
