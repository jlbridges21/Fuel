-- Point & Eat database security & integrity tests (run by scripts/test-db.sh).
-- Each block raises an exception on failure; ON_ERROR_STOP aborts the run.
\set ON_ERROR_STOP on
\set QUIET on

-- ---------------------------------------------------------------- setup (as owner)
insert into public.approved_emails (email, grant_role) values ('alice@example.com', 'super_admin'), ('bob@example.com', 'user');
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('11111111-1111-1111-1111-111111111111', 'Alice@Example.com', '{"display_name":"Alice"}', now()),
  ('22222222-2222-2222-2222-222222222222', 'bob@example.com', '{"display_name":"Bob"}', now());

do $$ begin
  if (select count(*) from public.profiles) <> 2 then raise exception 'FAIL: profiles not auto-created'; end if;
  if (select role from public.profiles where id = '11111111-1111-1111-1111-111111111111') <> 'super_admin' then raise exception 'FAIL: grant_role not applied'; end if;
  raise notice 'PASS: profiles auto-created with roles from allowlist';
end $$;

-- Sign-up is open: anyone gets a regular account on the free trial.
insert into auth.users (id, email) values ('99999999-9999-9999-9999-999999999999', 'mallory@example.com');
do $$ begin
  if (select role || '/' || plan || '/' || trial_scan_limit from public.profiles where id = '99999999-9999-9999-9999-999999999999') <> 'user/trial/50' then
    raise exception 'FAIL: open sign-up should create a trial user with 50 scans';
  end if;
  raise notice 'PASS: open sign-up creates a trial user';
end $$;

-- A user can't upgrade their own plan or scan limit.
set role authenticated;
do $$ begin perform set_config('request.jwt.claims', '{"sub":"99999999-9999-9999-9999-999999999999","role":"authenticated"}', false); end $$;
do $$ begin
  begin
    update public.profiles set plan = 'annual' where id = '99999999-9999-9999-9999-999999999999';
    raise exception 'FAIL: user changed their own plan';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.profiles set trial_scan_limit = 9999 where id = '99999999-9999-9999-9999-999999999999';
    raise exception 'FAIL: user changed their own scan limit';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS: plan and scan limit are protected';
end $$;
-- Early-access requests are server-only.
do $$ begin
  if (select count(*) from public.early_access_requests) <> 0 then raise exception 'FAIL: end user can read early access requests'; end if;
  begin
    insert into public.early_access_requests (first_name, email) values ('X', 'x@example.com');
    raise exception 'FAIL: end user inserted an early access request';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS: early access requests are server-only';
end $$;
reset role;
delete from auth.users where id = '99999999-9999-9999-9999-999999999999';

-- ---------------------------------------------------------------- Alice logs food
set role authenticated;
do $$ begin perform set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', false); end $$;

select public.save_food_entry(
  '{"client_request_id":"aaaaaaaa-0000-0000-0000-000000000001","name":"Chicken & Rice","logged_at":"2026-11-27T18:00:00Z","local_date":"2026-11-27","timezone":"America/Chicago","meal_type":"lunch","method":"photo","source":"ai"}',
  '[{"name":"Chicken","quantity":170,"unit":"g","grams":170,"calories":280,"protein_g":53,"carbs_g":0,"fat_g":6,"source":"ai"},
    {"name":"Rice","quantity":200,"unit":"g","grams":200,"calories":260,"protein_g":5,"carbs_g":57,"fat_g":0.6,"fiber_g":null,"source":"usda"}]'
) as r \gset

-- Duplicate submission returns the same entry, no second row.
do $$
declare r jsonb;
begin
  r := public.save_food_entry('{"client_request_id":"aaaaaaaa-0000-0000-0000-000000000001","name":"dup","logged_at":"2026-11-27T18:00:00Z","local_date":"2026-11-27","timezone":"UTC","meal_type":"lunch","method":"photo"}', '[]');
  if not (r->>'duplicate')::boolean then raise exception 'FAIL: duplicate not detected'; end if;
  if (select count(*) from public.food_entries) <> 1 then raise exception 'FAIL: duplicate row created'; end if;
  raise notice 'PASS: idempotent create (duplicate submission ignored)';
end $$;

-- Derived totals view (single source of truth); unknown stays unknown.
do $$
declare t record;
begin
  select * into t from public.food_entry_totals;
  if t.calories <> 540 or t.protein_g <> 58 then raise exception 'FAIL: totals wrong %', row_to_json(t); end if;
  if t.unknown_secondary = 0 then raise exception 'FAIL: unknown nutrients not tracked'; end if;
  raise notice 'PASS: totals derived from ingredients (540 kcal)';
end $$;

-- Optimistic concurrency: stale version rejected.
do $$
declare v_id uuid := (select id from public.food_entries limit 1);
begin
  perform public.save_food_entry(jsonb_build_object('id', v_id, 'serving_multiplier', 0.5), null, 1);
  if (select serving_multiplier from public.food_entries where id = v_id) <> 0.5 then raise exception 'FAIL: update not applied'; end if;
  begin
    perform public.save_food_entry(jsonb_build_object('id', v_id, 'serving_multiplier', 2), null, 1);
    raise exception 'FAIL: stale version accepted';
  exception when serialization_failure then
    raise notice 'PASS: concurrent edit with stale version rejected';
  end;
  if (select calories from public.food_entry_totals where entry_id = v_id) <> 270 then raise exception 'FAIL: multiplier not applied to totals'; end if;
  raise notice 'PASS: portion multiplier scales totals (270 kcal at 50%%)';
end $$;

-- Users cannot elevate themselves.
do $$ begin
  begin
    update public.profiles set role = 'super_admin' where id = '22222222-2222-2222-2222-222222222222';
  exception when others then null;
  end;
  begin
    update public.profiles set status = 'active', role = 'user' where id = auth.uid();
    raise exception 'FAIL: user changed own role';
  exception when insufficient_privilege then
    raise notice 'PASS: user cannot modify own role/status';
  end;
end $$;

-- Users can update their own non-protected fields.
update public.profiles set units = 'metric' where id = auth.uid();

-- Storage: own folder only.
insert into storage.objects (bucket_id, name) values ('meal-photos', '11111111-1111-1111-1111-111111111111/a.jpg');
do $$ begin
  begin
    insert into storage.objects (bucket_id, name) values ('meal-photos', '22222222-2222-2222-2222-222222222222/evil.jpg');
    raise exception 'FAIL: wrote into another user''s folder';
  exception when insufficient_privilege then
    raise notice 'PASS: storage writes limited to own folder';
  end;
end $$;

insert into public.coach_conversations (id, user_id, title) values ('cccccccc-0000-0000-0000-000000000001', auth.uid(), 'Alice chat');
insert into public.coach_messages (conversation_id, user_id, role, content) values ('cccccccc-0000-0000-0000-000000000001', auth.uid(), 'user', 'private question');
insert into public.weight_entries (user_id, weight_kg, measured_at, local_date) values (auth.uid(), 80, now(), current_date);

-- Platform tables are invisible to end users.
do $$ begin
  if (select count(*) from public.ai_usage_logs) <> 0 or (select count(*) from public.app_settings) <> 0 or (select count(*) from public.approved_emails) <> 0 then
    raise exception 'FAIL: platform tables readable by user';
  end if;
  begin
    update public.app_settings set settings = '{"budget":{"monthlyUsd":1000}}';
    if found then raise exception 'FAIL: user modified app settings'; end if;
  exception when insufficient_privilege then null;
  end;
  if exists (select 1 from public.app_settings) then raise exception 'FAIL'; end if;
  raise notice 'PASS: users cannot read/modify spending controls, usage logs or allowlist';
end $$;

do $$ begin
  begin
    perform public.reserve_ai_budget(auth.uid(), gen_random_uuid(), 'photo', 'anthropic', 'x', 0, 1000, false, 100, 100);
    raise exception 'FAIL: user could call reserve_ai_budget';
  exception when insufficient_privilege then
    raise notice 'PASS: budget function not callable by users';
  end;
  begin
    perform public.reserve_user_ai_budget(auth.uid(), gen_random_uuid(), 'photo', 'anthropic', 'x', 0, 1000, 100, 100);
    raise exception 'FAIL: user could call reserve_user_ai_budget';
  exception when insufficient_privilege then
    raise notice 'PASS: per-user budget function not callable by users';
  end;
  begin
    insert into public.user_consents (user_id, kind, version, granted) values (auth.uid(), 'ai_processing', 'x', true);
    raise exception 'FAIL: user wrote a consent record directly';
  exception when insufficient_privilege then
    raise notice 'PASS: consent records are written only by the server';
  end;
end $$;

-- ---------------------------------------------------------------- Bob tries to access Alice's data
reset role;
set role authenticated;
do $$ begin perform set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', false); end $$;

do $$
declare v_id uuid;
begin
  if (select count(*) from public.food_entries) <> 0 then raise exception 'FAIL: Bob can read Alice meals'; end if;
  if (select count(*) from public.food_entry_ingredients) <> 0 then raise exception 'FAIL: Bob can read Alice ingredients'; end if;
  if (select count(*) from public.food_entry_totals) <> 0 then raise exception 'FAIL: Bob can read Alice totals'; end if;
  if (select count(*) from public.coach_messages) <> 0 or (select count(*) from public.coach_conversations) <> 0 then raise exception 'FAIL: Bob can read Alice coach'; end if;
  if (select count(*) from public.weight_entries) <> 0 then raise exception 'FAIL: Bob can read Alice weight'; end if;
  if (select count(*) from storage.objects) <> 0 then raise exception 'FAIL: Bob can list Alice photos'; end if;
  if (select count(*) from public.profiles) <> 1 then raise exception 'FAIL: Bob sees other profiles'; end if;
  raise notice 'PASS: user B cannot read user A''s meals, ingredients, totals, coach, weight, photos';

  update public.food_entries set name = 'hacked';
  delete from public.food_entries;
  reset role;
  if exists (select 1 from public.food_entries where name = 'hacked') or (select count(*) from public.food_entries) <> 1 then
    raise exception 'FAIL: Bob modified Alice meal';
  end if;
  raise notice 'PASS: user B cannot edit or delete user A''s meals';
end $$;

set role authenticated;
do $$ begin perform set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', false); end $$;

-- Bob cannot edit Alice's entry through the RPC by guessing its id.
do $$
declare v_id uuid;
begin
  reset role; select id into v_id from public.food_entries limit 1; set role authenticated;
  begin
    perform public.save_food_entry(jsonb_build_object('id', v_id, 'name', 'pwned'), null, null);
    raise exception 'FAIL: RPC let Bob edit Alice entry';
  exception when no_data_found then
    raise notice 'PASS: RPC rejects other users'' record ids';
  end;
end $$;

-- Bob cannot attach ingredients to Alice's entry.
do $$
declare v_id uuid;
begin
  reset role; select id into v_id from public.food_entries limit 1; set role authenticated;
  begin
    insert into public.food_entry_ingredients (entry_id, user_id, name, quantity, unit) values (v_id, auth.uid(), 'x', 1, 'g');
    raise exception 'FAIL: ingredient injected into another user''s entry';
  exception when insufficient_privilege then
    raise notice 'PASS: cannot inject ingredients into another user''s meal';
  end;
end $$;

-- Bob cannot write a coach message into Alice's conversation.
do $$ begin
  begin
    insert into public.coach_messages (conversation_id, user_id, role, content) values ('cccccccc-0000-0000-0000-000000000001', auth.uid(), 'user', 'x');
    raise exception 'FAIL: wrote into another user''s conversation';
  exception when insufficient_privilege then
    raise notice 'PASS: cannot post into another user''s coach conversation';
  end;
end $$;

-- Bob cannot insert rows owned by Alice.
do $$ begin
  begin
    insert into public.water_entries (user_id, amount_ml, local_date) values ('11111111-1111-1111-1111-111111111111', 250, current_date);
    raise exception 'FAIL: inserted row for another user';
  exception when insufficient_privilege then
    raise notice 'PASS: cannot create records owned by another user';
  end;
end $$;

-- Anonymous visitors see nothing.
reset role;
set role anon;
do $$ begin perform set_config('request.jwt.claims', '{"role":"anon"}', false); end $$;
do $$ begin
  if (select count(*) from public.food_entries) <> 0 or (select count(*) from public.profiles) <> 0 then raise exception 'FAIL: anon can read data'; end if;
  raise notice 'PASS: anonymous requests see no data';
end $$;

-- ---------------------------------------------------------------- service role: budget safeguard
reset role;
do $$ begin perform set_config('request.jwt.claims', '{"role":"service_role"}', false); end $$;
set role service_role;

do $$
declare r jsonb; i int;
begin
  -- Budget $0.01, hard limit on. Reservation of $0.004 each: 2 fit, 3rd blocked (pending counts).
  r := public.reserve_ai_budget('11111111-1111-1111-1111-111111111111', gen_random_uuid(), 'photo', 'anthropic', 'claude-haiku-5-5', 0.004, 0.01, true, 100, 100);
  if not (r->>'ok')::boolean then raise exception 'FAIL: first reservation blocked'; end if;
  r := public.reserve_ai_budget('11111111-1111-1111-1111-111111111111', gen_random_uuid(), 'photo', 'anthropic', 'claude-haiku-5-5', 0.004, 0.01, true, 100, 100);
  r := public.reserve_ai_budget('11111111-1111-1111-1111-111111111111', gen_random_uuid(), 'photo', 'anthropic', 'claude-haiku-5-5', 0.004, 0.01, true, 100, 100);
  if (r->>'ok')::boolean or r->>'reason' <> 'budget' then raise exception 'FAIL: in-flight reservations not counted: %', r; end if;
  raise notice 'PASS: hard budget safeguard blocks requests incl. in-flight reservations';

  -- With the hard limit off, requests continue.
  r := public.reserve_ai_budget('11111111-1111-1111-1111-111111111111', gen_random_uuid(), 'photo', 'anthropic', 'claude-haiku-5-5', 0.004, 0.01, false, 100, 100);
  if not (r->>'ok')::boolean then raise exception 'FAIL: soft limit blocked'; end if;
  raise notice 'PASS: disabling the hard limit allows requests';

  -- Per-user throttle.
  for i in 1..3 loop
    r := public.reserve_ai_budget('22222222-2222-2222-2222-222222222222', gen_random_uuid(), 'coach', 'anthropic', 'x', 0, 100, true, 3, 100);
  end loop;
  r := public.reserve_ai_budget('22222222-2222-2222-2222-222222222222', gen_random_uuid(), 'coach', 'anthropic', 'x', 0, 100, true, 3, 100);
  if r->>'reason' <> 'rate_limited' then raise exception 'FAIL: throttle not applied: %', r; end if;
  raise notice 'PASS: per-user request throttling';
end $$;

-- ---------------------------------------------------------------- per-user monthly AI budget
do $$
declare
  r jsonb; i int; ok_count int := 0;
  a uuid := '11111111-1111-1111-1111-111111111111';
  b uuid := '22222222-2222-2222-2222-222222222222';
begin
  delete from public.ai_usage_logs where user_id = a;
  -- $2 limit, $0.75 each: two fit, the third is blocked while the others are in flight.
  for i in 1..3 loop
    r := public.reserve_user_ai_budget(a, gen_random_uuid(), 'photo', 'anthropic', 'x', 0.75, 2, 100, 100);
    if (r->>'ok')::boolean then ok_count := ok_count + 1; end if;
  end loop;
  if ok_count <> 2 or r->>'reason' <> 'budget' then raise exception 'FAIL: per-user budget let % through: %', ok_count, r; end if;
  if public.user_ai_month_spend(a) <> 1.5 then raise exception 'FAIL: month spend %', public.user_ai_month_spend(a); end if;
  raise notice 'PASS: per-user budget counts requests in flight';

  r := public.reserve_user_ai_budget(b, gen_random_uuid(), 'photo', 'anthropic', 'x', 0.75, 2, 100, 100);
  if not (r->>'ok')::boolean then raise exception 'FAIL: one user at the limit blocked another: %', r; end if;
  raise notice 'PASS: one user reaching the limit does not affect another';

  -- A finished request frees the difference between its reserved and real cost.
  update public.ai_usage_logs set status = 'success', estimated_cost_usd = 0.01 where user_id = a and status = 'pending';
  r := public.reserve_user_ai_budget(a, gen_random_uuid(), 'coach', 'anthropic', 'x', 0.75, 2, 100, 100);
  if not (r->>'ok')::boolean then raise exception 'FAIL: settled cost not used: %', r; end if;

  -- Last month's spending does not count.
  update public.ai_usage_logs set status = 'success', estimated_cost_usd = 5,
    created_at = (date_trunc('month', now() at time zone 'utc') at time zone 'utc') - interval '1 second' where user_id = a;
  if public.user_ai_month_spend(a) <> 0 then raise exception 'FAIL: last month counted'; end if;
  raise notice 'PASS: per-user budget resets at the start of the UTC month';

  -- An abandoned request keeps its reserved cost.
  delete from public.ai_usage_logs where user_id = a;
  insert into public.ai_usage_logs (user_id, request_id, feature, provider, model, status, reserved_cost_usd, created_at)
    values (a, gen_random_uuid(), 'photo', 'anthropic', 'x', 'pending', 0.5, now() - interval '16 minutes');
  perform public.expire_stale_ai_reservations();
  if (select estimated_cost_usd from public.ai_usage_logs where user_id = a) <> 0.5 then raise exception 'FAIL: abandoned request became free'; end if;
  raise notice 'PASS: abandoned requests are charged what they reserved';
end $$;

-- ---------------------------------------------------------------- offline retries and push tokens
do $$
declare k uuid := gen_random_uuid();
begin
  insert into public.water_entries (user_id, amount_ml, local_date, client_request_id) values ('11111111-1111-1111-1111-111111111111', 250, current_date, k);
  begin
    insert into public.water_entries (user_id, amount_ml, local_date, client_request_id) values ('11111111-1111-1111-1111-111111111111', 250, current_date, k);
    raise exception 'FAIL: the same water entry saved twice';
  exception when unique_violation then raise notice 'PASS: a retried water entry is saved once';
  end;
  insert into public.push_subscriptions (user_id, endpoint, platform, environment) values ('11111111-1111-1111-1111-111111111111', 'apns:' || repeat('ab', 32), 'ios', 'sandbox');
  begin
    insert into public.push_subscriptions (user_id, endpoint) values ('11111111-1111-1111-1111-111111111111', 'https://push.example/x');
    raise exception 'FAIL: web push subscription saved without keys';
  exception when check_violation then raise notice 'PASS: push subscriptions are complete for their platform';
  end;
end $$;

-- ---------------------------------------------------------------- erasing traces before deletion
do $$
declare b uuid := '22222222-2222-2222-2222-222222222222'; v_email text;
begin
  select email into v_email from public.profiles where id = b;
  insert into public.message_log (user_id, to_email, channel, subject) values (b, v_email, 'email', 'Hi Bob');
  insert into public.revenuecat_events (id, type, app_user_id, user_id, payload) values ('evt-b', 'INITIAL_PURCHASE', b::text, b, '{"name":"Bob"}');
  insert into public.admin_audit_log (action, target_type, target_id, after) values ('user.update', 'user', b::text, '{"email":"x"}');
  perform public.erase_user_traces(b, v_email);
  if exists (select 1 from public.message_log where to_email = v_email or subject = 'Hi Bob')
     or exists (select 1 from public.revenuecat_events where payload::text like '%Bob%' or app_user_id is not null)
     or exists (select 1 from public.admin_audit_log where target_id = b::text) then
    raise exception 'FAIL: personal details left after erase_user_traces';
  end if;
  delete from public.message_log; delete from public.revenuecat_events; delete from public.admin_audit_log;
  raise notice 'PASS: kept bookkeeping rows no longer identify the person';
end $$;

-- ---------------------------------------------------------------- account deletion cascades
reset role;
delete from auth.users where id = '22222222-2222-2222-2222-222222222222';
do $$ begin
  if exists (select 1 from public.profiles where id = '22222222-2222-2222-2222-222222222222') then raise exception 'FAIL: profile not deleted'; end if;
  if exists (select 1 from public.ai_usage_logs where user_id = '22222222-2222-2222-2222-222222222222') then raise exception 'FAIL: usage not anonymized'; end if;
  if (select count(*) from public.ai_usage_logs where user_id is null and feature = 'coach') <> 3 then raise exception 'FAIL: usage records not retained anonymized'; end if;
  raise notice 'PASS: deleting a user cascades data and anonymizes cost records';
end $$;

-- Deleting a meal photo record keeps the meal and nutrition.
do $$
declare v_id uuid := (select id from public.food_entries limit 1);
begin
  insert into public.food_entry_photos (entry_id, user_id, storage_path, expires_at) values (v_id, '11111111-1111-1111-1111-111111111111', 'x/old.jpg', now() - interval '1 day');
  update public.food_entry_photos set deleted_at = now() where expires_at < now();
  if (select count(*) from public.food_entry_ingredients where entry_id = v_id) <> 2 then raise exception 'FAIL: ingredients lost'; end if;
  if (select calories from public.food_entry_totals where entry_id = v_id) is null then raise exception 'FAIL: nutrition lost'; end if;
  raise notice 'PASS: photo expiry preserves meal, ingredients and nutrition';
end $$;

-- ================================================================ health & activity (migration 2)
reset role;
insert into public.approved_emails (email) values ('dave@example.com');
insert into auth.users (id, email, email_confirmed_at) values ('33333333-3333-3333-3333-333333333333', 'dave@example.com', now());

-- Service role ingest: idempotent and out-of-order safe.
do $$
declare r text;
begin
  r := public.upsert_daily_activity('11111111-1111-1111-1111-111111111111', 'garmin', '{"local_date":"2026-11-27","active_kcal":250,"snapshot_at":"2026-11-27T10:00:00Z"}');
  r := public.upsert_daily_activity('11111111-1111-1111-1111-111111111111', 'garmin', '{"local_date":"2026-11-27","active_kcal":400,"snapshot_at":"2026-11-27T14:00:00Z"}');
  r := public.upsert_daily_activity('11111111-1111-1111-1111-111111111111', 'garmin', '{"local_date":"2026-11-27","active_kcal":650,"snapshot_at":"2026-11-27T20:00:00Z"}');
  if (select active_kcal from public.daily_activity where user_id = '11111111-1111-1111-1111-111111111111' and local_date = '2026-11-27') <> 650 then raise exception 'FAIL: repeated syncs did not replace'; end if;
  if (select count(*) from public.daily_activity) <> 1 then raise exception 'FAIL: duplicate activity rows'; end if;
  r := public.upsert_daily_activity('11111111-1111-1111-1111-111111111111', 'garmin', '{"local_date":"2026-11-27","active_kcal":250,"snapshot_at":"2026-11-27T10:00:00Z"}');
  if r <> 'stale_ignored' or (select active_kcal from public.daily_activity where local_date = '2026-11-27') <> 650 then raise exception 'FAIL: older snapshot overwrote newer'; end if;
  -- A second source is stored separately (never summed).
  r := public.upsert_daily_activity('11111111-1111-1111-1111-111111111111', 'apple_health', '{"local_date":"2026-11-27","active_kcal":640,"snapshot_at":"2026-11-27T20:00:00Z"}');
  if (select count(*) from public.daily_activity) <> 2 then raise exception 'FAIL: sources not kept separate'; end if;
  insert into public.health_integrations (user_id, provider, method, status, encrypted_credentials) values ('11111111-1111-1111-1111-111111111111', 'garmin', 'personal_api', 'connected', 'v1.secret');
  insert into public.health_pairing_codes (user_id, code_hash, expires_at) values ('11111111-1111-1111-1111-111111111111', 'abc', now() + interval '10 minutes');
  raise notice 'PASS: activity sync is idempotent, order-safe and per-source';
end $$;

set role authenticated;
do $$ begin perform set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', false); end $$;
do $$ begin
  if (select count(*) from public.daily_activity) <> 0 then raise exception 'FAIL: Dave sees Alice activity'; end if;
  if (select count(*) from public.health_integrations) <> 0 or (select count(*) from public.health_pairing_codes) <> 0 or (select count(*) from public.health_sync_credentials) <> 0 then raise exception 'FAIL: integration secrets visible'; end if;
  begin
    insert into public.daily_activity (user_id, source, local_date, active_kcal, snapshot_at) values ('11111111-1111-1111-1111-111111111111', 'garmin', '2026-11-28', 9999, now());
    raise exception 'FAIL: user wrote activity into another account';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.daily_activity (user_id, source, local_date, active_kcal, snapshot_at) values ('33333333-3333-3333-3333-333333333333', 'garmin', '2026-11-28', 9999, now());
    raise exception 'FAIL: user wrote activity directly (must go through sync)';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.upsert_daily_activity('11111111-1111-1111-1111-111111111111', 'garmin', '{"local_date":"2026-11-28","active_kcal":1,"snapshot_at":"2026-11-28T10:00:00Z"}');
    raise exception 'FAIL: user called upsert_daily_activity';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS: activity & integration data isolated; only the server can write imported activity';
end $$;

-- Own settings/plans/templates/workouts work; others' are invisible.
insert into public.activity_settings (user_id, effective_from, mode) values ('33333333-3333-3333-3333-333333333333', '2026-11-01', 'manual');
insert into public.daily_activity_plans (user_id, local_date, plan) values ('33333333-3333-3333-3333-333333333333', '2026-11-27', 'rest');
insert into public.workout_templates (user_id, name, activity) values ('33333333-3333-3333-3333-333333333333', 'Easy run', 'running');
insert into public.exercise_entries (user_id, activity, status, logged_at, local_date) values ('33333333-3333-3333-3333-333333333333', 'hiit', 'planned', now(), '2026-11-27');
do $$ begin
  begin
    insert into public.activity_settings (user_id, effective_from, mode) values ('11111111-1111-1111-1111-111111111111', '2026-11-01', 'manual');
    raise exception 'FAIL: wrote another user''s settings';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS: settings, plans, templates and workouts are per-user';
end $$;

reset role;
set role authenticated;
do $$ begin perform set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', false); end $$;
do $$ begin
  if (select count(*) from public.workout_templates) <> 0 or (select count(*) from public.daily_activity_plans) <> 0 or (select count(*) from public.exercise_entries where activity = 'hiit') <> 0 then raise exception 'FAIL: Alice sees Dave data'; end if;
  if (select count(*) from public.daily_activity) <> 2 then raise exception 'FAIL: Alice cannot read own activity'; end if;
  delete from public.daily_activity where source = 'apple_health';
  if (select count(*) from public.daily_activity) <> 1 then raise exception 'FAIL: user cannot delete own imported data'; end if;
  raise notice 'PASS: users can read and delete their own imported activity';
end $$;
reset role;

-- ---------------------------------------------------------------- Strava
do $$ begin
  insert into public.health_integrations (user_id, provider, method, status, encrypted_credentials, external_account_id) values ('11111111-1111-1111-1111-111111111111', 'strava', 'oauth', 'connected', 'v1.tokens', '134815');
  begin
    insert into public.health_integrations (user_id, provider, method, status, external_account_id) values ('33333333-3333-3333-3333-333333333333', 'strava', 'oauth', 'connected', '134815');
    raise exception 'FAIL: one Strava athlete linked to two Point & Eat accounts';
  exception when unique_violation then null;
  end;
  insert into public.oauth_states (user_id, provider, state_hash, expires_at) values ('11111111-1111-1111-1111-111111111111', 'strava', 'hash', now() + interval '15 minutes');
  insert into public.strava_webhook_events (owner_id, object_type, object_id, aspect_type, event_time) values ('134815', 'activity', '1360128428', 'create', now());
  insert into public.exercise_entries (user_id, activity, status, logged_at, local_date, source, external_id, calories, calories_source, source_meta, retain_until)
    values ('11111111-1111-1111-1111-111111111111', 'running', 'completed', now(), current_date, 'strava', '1360128428', 500, 'imported', '{"provider":"strava"}', now() + interval '7 days');
  insert into public.activity_settings (user_id, effective_from, primary_source, mode) values ('11111111-1111-1111-1111-111111111111', '2026-11-30', 'strava', 'wearable');
  raise notice 'PASS: Strava source, integration and queues accepted; one athlete per Point & Eat account';
end $$;

set role authenticated;
do $$ begin perform set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', false); end $$;
do $$ begin
  if (select count(*) from public.oauth_states) <> 0 or (select count(*) from public.strava_webhook_events) <> 0 then raise exception 'FAIL: Strava server tables readable'; end if;
  if (select count(*) from public.exercise_entries where source = 'strava') <> 0 then raise exception 'FAIL: Dave sees Alice''s Strava workouts'; end if;
  begin
    insert into public.oauth_states (user_id, provider, state_hash, expires_at) values ('33333333-3333-3333-3333-333333333333', 'strava', 'forged', now() + interval '1 hour');
    raise exception 'FAIL: user created an OAuth state';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS: OAuth states, webhook queue and Strava workouts are private';
end $$;
reset role;

-- ---------------------------------------------------------------- Fuel Run
set role authenticated;
do $$ begin perform set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', false); end $$;
insert into public.runner_profiles (user_id, onboarding_status, ability, health_notes) values ('11111111-1111-1111-1111-111111111111', 'completed', 'recreational', '{"pain":"mild","notes":"left knee"}');
insert into public.races (user_id, name, race_date, distance_km) values ('11111111-1111-1111-1111-111111111111', 'City Half', '2027-03-14', 21.0975);
select public.fr_create_plan(
  '{"goal_type":"race","title":"Half","start_date":"2026-12-01","end_date":"2027-03-14","methodology_version":"test"}',
  '[{"week_number":1,"start_date":"2026-11-30","phase":"base","planned_km":15}]',
  '[{"week_number":1,"scheduled_date":"2026-12-01","kind":"run","type":"easy","title":"Easy Run","planned_distance_km":5,"structure":[{"kind":"run","zone":"easy","distance_m":5000}]},
    {"week_number":1,"scheduled_date":"2026-12-03","kind":"run","type":"tempo","title":"Tempo","planned_distance_km":10,"structure":[{"kind":"work","zone":"tempo","distance_m":10000}]}]'
) as plan_id \gset

do $$
declare v_plan uuid := (select id from public.training_plans where status = 'active');
declare v_w uuid := (select id from public.scheduled_workouts where type = 'easy');
declare r jsonb;
begin
  if (select count(*) from public.scheduled_workouts) <> 2 then raise exception 'FAIL: plan workouts not created'; end if;
  if (select count(*) from public.training_plan_versions) <> 1 then raise exception 'FAIL: version 1 not recorded'; end if;
  -- versioned change with optimistic revision check
  r := public.fr_apply_changes(v_plan, jsonb_build_array(jsonb_build_object('op','update','id',v_w,'expected_revision',1,'fields',jsonb_build_object('scheduled_date','2026-12-02'))), '{"title":"Moved","classification":"minor"}');
  if (r->>'version')::int <> 2 then raise exception 'FAIL: plan version not bumped'; end if;
  if (select count(*) from public.training_adjustments) <> 1 then raise exception 'FAIL: adjustment not recorded'; end if;
  begin
    perform public.fr_apply_changes(v_plan, jsonb_build_array(jsonb_build_object('op','update','id',v_w,'expected_revision',1,'fields',jsonb_build_object('scheduled_date','2026-12-04'))), '{"title":"Stale"}');
    raise exception 'FAIL: stale revision accepted';
  exception when serialization_failure then null;
  end;
  -- completed history is immutable through adjustments
  update public.scheduled_workouts set status = 'completed' where id = v_w;
  begin
    perform public.fr_apply_changes(v_plan, jsonb_build_array(jsonb_build_object('op','update','id',v_w,'fields',jsonb_build_object('planned_distance_km',2))), '{"title":"Rewrite history"}');
    raise exception 'FAIL: completed workout rewritten';
  exception when serialization_failure then null;
  end;
  if (select planned_km from public.training_weeks) <> 15 then raise exception 'FAIL: weekly total not kept consistent (%)', (select planned_km from public.training_weeks); end if;
  -- one active plan: creating a new plan archives the previous one atomically
  perform public.fr_create_plan('{"goal_type":"maintain","title":"Maintain","start_date":"2026-12-05","end_date":"2027-01-31","methodology_version":"test"}', '[]', '[]');
  if (select count(*) from public.training_plans where status = 'active') <> 1 or (select count(*) from public.training_plans where status = 'archived') <> 1 then raise exception 'FAIL: previous plan not archived'; end if;
  if (select status from public.scheduled_workouts where id = v_w) <> 'completed' then raise exception 'FAIL: completed history touched on archive'; end if;
  raise notice 'PASS: Fuel Run plans are atomic, versioned, revision-checked and history-preserving';
end $$;

insert into public.workout_results (user_id, local_date, distance_km, moving_s, client_request_id) values ('11111111-1111-1111-1111-111111111111', '2026-12-01', 5, 1800, 'bbbbbbbb-0000-0000-0000-000000000001');
do $$ begin
  begin
    insert into public.workout_results (user_id, local_date, distance_km, client_request_id) values ('11111111-1111-1111-1111-111111111111', '2026-12-01', 5, 'bbbbbbbb-0000-0000-0000-000000000001');
    raise exception 'FAIL: duplicate result request accepted';
  exception when unique_violation then null;
  end;
  insert into public.coach_conversations (user_id, title, context) values ('11111111-1111-1111-1111-111111111111', 'Run chat', 'run');
  raise notice 'PASS: result logging is idempotent; run coach conversations supported';
end $$;

-- Dave can see or change nothing of Alice's training data.
do $$ begin perform set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', false); end $$;
do $$
declare v_plan uuid;
begin
  if (select count(*) from public.runner_profiles) + (select count(*) from public.training_plans) + (select count(*) from public.scheduled_workouts) + (select count(*) from public.workout_results) + (select count(*) from public.races) + (select count(*) from public.training_adjustments) + (select count(*) from public.coach_conversations where context = 'run') <> 0 then
    raise exception 'FAIL: Dave can read Alice''s Fuel Run data';
  end if;
  update public.scheduled_workouts set title = 'hacked';
  if exists (select 1 from public.scheduled_workouts) then raise exception 'FAIL: visible after update'; end if;
  reset role;
  select id into v_plan from public.training_plans where status = 'active' and user_id = '11111111-1111-1111-1111-111111111111';
  set role authenticated;
  begin
    perform public.fr_apply_changes(v_plan, '[]', '{"title":"x"}');
    raise exception 'FAIL: Dave changed Alice''s plan';
  exception when no_data_found then null;
  end;
  begin
    insert into public.workout_feedback (user_id, result_id, rpe) select '33333333-3333-3333-3333-333333333333', id, 5 from public.workout_results limit 1;
  exception when others then null;
  end;
  begin
    insert into public.training_plans (user_id, goal_type, title, start_date, end_date, methodology_version) values ('11111111-1111-1111-1111-111111111111', 'x', 'x', '2026-12-01', '2026-12-02', 'x');
    raise exception 'FAIL: Dave created a plan for Alice';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS: Fuel Run data (plans, workouts, results, injury notes, races, coach) is private per user';
end $$;
reset role;

do $$ begin
  if (select count(*) from public.workout_feedback where user_id = '33333333-3333-3333-3333-333333333333') <> 0 then raise exception 'FAIL: feedback attached to another user''s result'; end if;
  insert into public.ai_usage_logs (request_id, feature, provider, model) values (gen_random_uuid(), 'run_screenshot', 'mock', 'mock');
  insert into public.notification_preferences (user_id, kind, time_local) values ('11111111-1111-1111-1111-111111111111', 'run_workout', '07:00');
  raise notice 'PASS: Fuel Run AI cost categories and reminder kinds accepted';
end $$;

\echo 'ALL DATABASE TESTS PASSED'
