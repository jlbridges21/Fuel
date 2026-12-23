-- Fixes from the review before the App Store launch.
do $$
declare
  u uuid := 'c9c9c9c9-0000-0000-0000-000000000001';
  s uuid := gen_random_uuid();
  n integer;
  r jsonb;
begin
  insert into public.approved_emails (email, status, grant_role) values ('revoked-admin@example.com', 'revoked', 'super_admin'), ('real-admin@example.com', 'approved', 'super_admin');
  insert into auth.users (id, email, email_confirmed_at) values (u, 'revoked-admin@example.com', now()), ('c9c9c9c9-0000-0000-0000-000000000002', 'real-admin@example.com', now());
  if (select role from public.profiles where id = u) <> 'user' then raise exception 'FAIL: a revoked invitation still made an admin'; end if;
  if (select role from public.profiles where id = 'c9c9c9c9-0000-0000-0000-000000000002') <> 'super_admin' then raise exception 'FAIL: an approved invitation gave no role'; end if;
  raise notice 'PASS: only an approved invitation gives a role';

  insert into public.scans (id, user_id, kind, local_date, captured_at, timezone, status, attempts, lease_until) values (s, u, 'photo', current_date, now(), 'UTC', 'processing', 4, now() - interval '1 second');
  insert into public.ai_usage_logs (user_id, request_id, feature, provider, model, status, reserved_cost_usd, scan_id) values (u, gen_random_uuid(), 'photo', 'x', 'x', 'pending', 0.02, s);
  select count(*) into n from public.claim_scan(s, 75);
  if n <> 0 or (select status from public.scans where id = s) <> 'failed' then raise exception 'FAIL: a scan that keeps timing out was started again'; end if;
  if exists (select 1 from public.ai_usage_logs where scan_id = s and status = 'pending') then raise exception 'FAIL: its AI request stayed open'; end if;
  raise notice 'PASS: a scan that keeps timing out gives up';

  for i in 1..3 loop r := public.reserve_scan_ai_budget(u, gen_random_uuid(), 'photo', 'x', 'x', 0, 2, 100, 100, 2); end loop;
  if (r ->> 'ok')::boolean or r ->> 'reason' <> 'trial' then raise exception 'FAIL: a third scan on a limit of two: %', r; end if;
  raise notice 'PASS: free scans are counted and reserved together';

  insert into public.device_keys (user_id, key_hash) values (u, 'h1'), ('c9c9c9c9-0000-0000-0000-000000000002', 'h2');
  update auth.users set email_confirmed_at = now() where id = u;
  if (select revoked_at from public.device_keys where key_hash = 'h1') is not null then raise exception 'FAIL: an unrelated change ended the key'; end if;
  update auth.users set encrypted_password = 'new' where id = u;
  if (select revoked_at from public.device_keys where key_hash = 'h1') is null then raise exception 'FAIL: the key outlived a password change'; end if;
  if (select revoked_at from public.device_keys where key_hash = 'h2') is not null then raise exception 'FAIL: someone else''s key was ended'; end if;
  raise notice 'PASS: a password change ends that person''s background keys';
end $$;
