-- Fuel database security & integrity tests (run by scripts/test-db.sh).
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

-- Unapproved signups are rejected by the database itself.
do $$ begin
  begin
    insert into auth.users (email) values ('mallory@example.com');
    raise exception 'FAIL: unapproved signup was allowed';
  exception when insufficient_privilege then
    raise notice 'PASS: unapproved email blocked at signup';
  end;
end $$;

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

\echo 'ALL DATABASE TESTS PASSED'
