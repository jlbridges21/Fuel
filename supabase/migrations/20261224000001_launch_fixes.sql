-- =============================================================================
-- Point & Eat: fixes found in the review before the App Store launch.
--
-- Safe to run more than once. Run it in the Supabase SQL Editor BEFORE deploying
-- the matching app code. The version of the site that is live today keeps working
-- after this runs.
-- =============================================================================

-- 1. A revoked invitation gives nothing -------------------------------------------------
-- Sign-up is open to everyone, but only an invitation that is still approved may give a role.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_role text;
begin
  select grant_role into v_role from public.approved_emails where email = lower(new.email) and status = 'approved';
  insert into public.profiles (id, email, display_name, role)
  values (
    new.id,
    lower(new.email),
    nullif(new.raw_user_meta_data ->> 'display_name', ''),
    coalesce(v_role, 'user')
  )
  on conflict (id) do nothing;
  return new;
end $$;
update public.approved_emails set grant_role = 'user' where status = 'revoked' and grant_role <> 'user';

-- 2. A scan whose worker keeps dying stops after four tries ------------------------------
-- Before, only a worker that lived to report its error could give up, so a scan that always
-- ran out of time started over again and again, each time costing the person AI allowance.
create or replace function public.claim_scan(p_id uuid, p_lease_seconds integer default 75)
returns setof public.scans language plpgsql security definer set search_path = public as $$
declare v scans%rowtype;
begin
  update scans set status = 'failed', lease_until = null, error_code = 'timeout', message = 'This took too long to analyze.'
   where id = p_id and status = 'processing' and lease_until < now() and attempts >= 4;
  if found then
    update ai_usage_logs set status = 'error', error_category = 'abandoned', completed_at = now(), estimated_cost_usd = reserved_cost_usd
     where scan_id = p_id and status = 'pending';
    return;
  end if;
  update scans set status = 'processing', attempts = attempts + 1, lease_until = now() + make_interval(secs => p_lease_seconds)
   where id = p_id
     and ((status = 'queued' and next_attempt_at <= now()) or (status = 'processing' and lease_until < now()))
  returning * into v;
  if not found then return; end if;
  update ai_usage_logs set status = 'error', error_category = 'abandoned', completed_at = now(), estimated_cost_usd = reserved_cost_usd
   where scan_id = p_id and status = 'pending';
  return next v;
end $$;
revoke all on function public.claim_scan(uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_scan(uuid, integer) to service_role;

-- 3. Free scans can't be overspent by sending several at once ----------------------------
-- The count and the reservation now happen under the same per-person lock. The old function
-- stays for the version of the site that is live while this runs.
create or replace function public.reserve_scan_ai_budget(
  p_user_id uuid,
  p_request_id uuid,
  p_feature text,
  p_provider text,
  p_model text,
  p_estimated_cost numeric,
  p_user_monthly_budget numeric,
  p_per_minute_limit integer,
  p_per_hour_limit integer,
  p_trial_limit integer
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_used integer;
begin
  if p_user_id is null then raise exception 'user required' using errcode = '22004'; end if;
  perform pg_advisory_xact_lock(hashtext('fuel_ai_user_budget'), hashtext(p_user_id::text));
  select count(*) into v_used from ai_usage_logs
   where user_id = p_user_id and feature in ('photo', 'label', 'text') and status in ('success', 'pending');
  if v_used >= p_trial_limit then return jsonb_build_object('ok', false, 'reason', 'trial', 'used', v_used); end if;
  return public.reserve_user_ai_budget(p_user_id, p_request_id, p_feature, p_provider, p_model, p_estimated_cost, p_user_monthly_budget, p_per_minute_limit, p_per_hour_limit);
end $$;
revoke all on function public.reserve_scan_ai_budget(uuid, uuid, text, text, text, numeric, numeric, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.reserve_scan_ai_budget(uuid, uuid, text, text, text, numeric, numeric, integer, integer, integer) to service_role;

-- 4. Changing the password ends the background keys of every phone -----------------------
-- A lost phone loses access. The person's own phone asks for a new key when it's next opened.
create or replace function public.revoke_keys_on_password_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.device_keys set revoked_at = now() where user_id = new.id and revoked_at is null;
  return new;
end $$;
revoke all on function public.revoke_keys_on_password_change() from public, anon, authenticated;
drop trigger if exists on_auth_password_changed on auth.users;
create trigger on_auth_password_changed after update of encrypted_password on auth.users
  for each row when (old.encrypted_password is distinct from new.encrypted_password)
  execute function public.revoke_keys_on_password_change();
