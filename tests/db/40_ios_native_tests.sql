-- Native iPhone experience: scans, device keys, exact undo.
insert into auth.users (id, email, email_confirmed_at) values
  ('b8b8b8b8-0000-0000-0000-000000000001', 'scan-a@example.com', now()),
  ('b8b8b8b8-0000-0000-0000-000000000002', 'scan-b@example.com', now());

do $$
declare
  a uuid := 'b8b8b8b8-0000-0000-0000-000000000001';
  s uuid := gen_random_uuid();
  n integer;
  one jsonb;
  two jsonb;
begin
  insert into public.scans (id, user_id, kind, local_date, captured_at, timezone) values (s, a, 'photo', current_date, now(), 'UTC');
  select count(*) into n from public.claim_scan(s, 75);
  if n <> 1 then raise exception 'FAIL: a queued scan can be claimed'; end if;
  select count(*) into n from public.claim_scan(s, 75);
  if n <> 0 then raise exception 'FAIL: a scan being worked on was claimed twice'; end if;
  -- The worker dies with an AI request open.
  insert into public.ai_usage_logs (user_id, request_id, feature, provider, model, status, reserved_cost_usd, scan_id) values (a, gen_random_uuid(), 'photo', 'x', 'x', 'pending', 0.02, s);
  update public.scans set lease_until = now() - interval '1 second' where id = s;
  select count(*) into n from public.claim_scan(s, 75);
  if n <> 1 then raise exception 'FAIL: an abandoned scan was not picked up again'; end if;
  select count(*) into n from public.ai_usage_logs where scan_id = s and status in ('pending', 'success');
  if n <> 0 then raise exception 'FAIL: the abandoned AI request still counts as a scan'; end if;
  update public.scans set status = 'done' where id = s;
  select count(*) into n from public.claim_scan(s, 75);
  if n <> 0 then raise exception 'FAIL: a finished scan was claimed'; end if;
  raise notice 'PASS: scans are claimed by one worker at a time and never after they finish';

  one := public.save_food_entry_for(a, jsonb_build_object('client_request_id', s, 'name', 'Bowl', 'logged_at', now(), 'local_date', current_date, 'timezone', 'UTC', 'meal_type', 'lunch', 'method', 'photo'), '[]'::jsonb);
  two := public.save_food_entry_for(a, jsonb_build_object('client_request_id', s, 'name', 'Bowl', 'logged_at', now(), 'local_date', current_date, 'timezone', 'UTC', 'meal_type', 'lunch', 'method', 'photo'), '[]'::jsonb);
  if one ->> 'id' <> two ->> 'id' or (select count(*) from public.food_entries where user_id = a) <> 1 then raise exception 'FAIL: a repeated scan made a second meal'; end if;
  if auth.uid() is not null then raise exception 'FAIL: acting for a user leaked into the session'; end if;
  raise notice 'PASS: one meal per scan, however often it is saved';
end $$;

do $$
declare
  a uuid := 'b8b8b8b8-0000-0000-0000-000000000001';
  b uuid := 'b8b8b8b8-0000-0000-0000-000000000002';
  w public.weight_entries%rowtype;
  w2 public.weight_entries%rowtype;
  water_id uuid; fav_id uuid; ex_id uuid;
begin
  insert into public.weight_entries (user_id, weight_kg, measured_at, local_date, note, source) values (a, 81.234, now() - interval '3 days', current_date - 3, 'after run', 'manual') returning * into w;
  delete from public.weight_entries where id = w.id;
  if public.restore_deleted_item(b, 'weight', w.id) is not null then raise exception 'FAIL: someone else restored this weight'; end if;
  if public.restore_deleted_item(a, 'weight', w.id) is null then raise exception 'FAIL: weight not restored'; end if;
  select * into w2 from public.weight_entries where id = w.id;
  w2.updated_at := w.updated_at;
  if w2 is distinct from w then raise exception 'FAIL: the restored weight differs'; end if;
  if public.restore_deleted_item(a, 'weight', w.id) is null then raise exception 'FAIL: restoring twice should succeed'; end if;

  insert into public.water_entries (user_id, amount_ml, local_date) values (a, 237, current_date) returning id into water_id;
  insert into public.favorite_foods (user_id, name, ingredients) values (a, 'Oats', '[]') returning id into fav_id;
  insert into public.exercise_entries (user_id, activity, logged_at, local_date) values (a, 'running', now(), current_date) returning id into ex_id;
  delete from public.water_entries where id = water_id;
  delete from public.favorite_foods where id = fav_id;
  delete from public.exercise_entries where id = ex_id;
  if public.restore_deleted_item(a, 'water', water_id) is null or public.restore_deleted_item(a, 'favorite', fav_id) is null or public.restore_deleted_item(a, 'exercise', ex_id) is null then
    raise exception 'FAIL: water, favorite or workout not restored';
  end if;
  raise notice 'PASS: undo restores the exact row, repeatedly, and only for its owner';
end $$;

set role authenticated;
do $$ begin
  perform set_config('request.jwt.claims', '{"sub":"b8b8b8b8-0000-0000-0000-000000000002","role":"authenticated"}', false);
  if (select count(*) from public.scans) <> 0 then raise exception 'FAIL: read another person''s scans'; end if;
  if (select count(*) from public.device_keys) <> 0 or (select count(*) from public.deleted_items) <> 0 then raise exception 'FAIL: server-only rows are readable'; end if;
  begin
    perform public.save_food_entry_for('b8b8b8b8-0000-0000-0000-000000000001', '{}', '[]');
    raise exception 'FAIL: a signed-in person acted for someone else';
  exception when insufficient_privilege then null; end;
  begin
    perform public.restore_deleted_item('b8b8b8b8-0000-0000-0000-000000000001', 'water', gen_random_uuid());
    raise exception 'FAIL: a signed-in person called restore directly';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims', '', false);
  raise notice 'PASS: scans are private and the helper functions are service-role only';
end $$;
reset role;

-- Deleting the account must still work, and must not leave copies behind.
delete from auth.users where id::text like 'b8b8b8b8%';
do $$ begin
  if exists (select 1 from public.deleted_items where user_id::text like 'b8b8b8b8%') then raise exception 'FAIL: deleted account left copies behind'; end if;
  raise notice 'PASS: deleting an account leaves no undo copies';
end $$;
