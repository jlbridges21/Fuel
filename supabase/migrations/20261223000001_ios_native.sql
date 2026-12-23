-- =============================================================================
-- Point & Eat: native iPhone experience.
--   1. Durable food scans (finish on the server even if the phone goes away)
--   2. Device keys: a restricted key for the app's background work, widgets and Siri
--   3. Exact undo for water, weight, workouts and favorites
--   4. Apple Health read and written directly by the iPhone app
--
-- Additive and safe to run more than once. Run it in the Supabase SQL Editor
-- BEFORE deploying the matching app code. The version of the site that is live
-- today keeps working after this runs: nothing it uses is removed or changed.
-- =============================================================================

-- 1. Durable scans ------------------------------------------------------------------------
-- One row per scan. The id is chosen by the phone and is also the meal's
-- client_request_id, so however often a scan is sent or retried there is one meal.
create table if not exists public.scans (
  id              uuid primary key,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  kind            text not null check (kind in ('photo', 'label', 'text')),
  method          text not null default 'photo' check (method in ('photo', 'label', 'text', 'voice')),
  status          text not null default 'queued' check (status in ('queued', 'processing', 'done', 'review', 'no_food', 'failed', 'canceled')),
  source          text not null default 'ios' check (source in ('ios', 'web')),
  local_date      date not null,
  captured_at     timestamptz not null,
  timezone        text not null check (char_length(timezone) <= 64),
  -- The day was picked by hand (logging for a past day), so only the time of day comes from captured_at.
  backdated       boolean not null default false,
  meal_type       text check (meal_type in ('breakfast', 'lunch', 'dinner', 'snack')),
  description     text check (description is null or char_length(description) <= 1500),
  photo_paths     text[] not null default '{}',
  -- The AI's answer, saved before the meal is: a retry never pays for a second answer.
  analysis        jsonb,
  entry_id        uuid references public.food_entries (id) on delete set null,
  error_code      text,
  message         text,
  questions       jsonb not null default '[]'::jsonb,
  attempts        integer not null default 0,
  lease_until     timestamptz,
  next_attempt_at timestamptz not null default now(),
  notified_at     timestamptz,
  dismissed_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists scans_user_date on public.scans (user_id, local_date);
create index if not exists scans_due on public.scans (next_attempt_at) where status in ('queued', 'processing');
alter table public.scans enable row level security;
drop policy if exists "scans: read own" on public.scans;
create policy "scans: read own" on public.scans for select to authenticated using (user_id = (select auth.uid()));
drop trigger if exists scans_updated_at on public.scans;
create trigger scans_updated_at before update on public.scans for each row execute function public.set_updated_at();

alter table public.ai_usage_logs add column if not exists scan_id uuid;
create index if not exists ai_usage_scan on public.ai_usage_logs (scan_id) where scan_id is not null;

-- Take one scan to work on. Only one worker can hold it; a worker that died loses it
-- when its lease runs out. An AI request the dead worker left open is closed, so the
-- retry can't count as a second free scan (its cost still counts toward the budget).
create or replace function public.claim_scan(p_id uuid, p_lease_seconds integer default 75)
returns setof public.scans language plpgsql security definer set search_path = public as $$
declare v scans%rowtype;
begin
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

-- Same as save_food_entry(), for server work done on a person's behalf without their session.
create or replace function public.save_food_entry_for(p_user_id uuid, p_entry jsonb, p_ingredients jsonb, p_expected_version integer default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_before text := current_setting('request.jwt.claims', true);
  v_out jsonb;
begin
  if p_user_id is null then raise exception 'user required' using errcode = '22004'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user_id, 'role', 'authenticated')::text, true);
  v_out := public.save_food_entry(p_entry, p_ingredients, p_expected_version);
  perform set_config('request.jwt.claims', coalesce(v_before, ''), true);
  return v_out;
end $$;
revoke all on function public.save_food_entry_for(uuid, jsonb, jsonb, integer) from public, anon, authenticated;
grant execute on function public.save_food_entry_for(uuid, jsonb, jsonb, integer) to service_role;

-- 2. Device keys ---------------------------------------------------------------------------
-- The phone's background uploads, widgets, Siri and Health sync can run when the sign-in
-- has gone stale, and must never refresh it. They use this key instead. It opens only the
-- few routes that ask for it, is stored as a hash, and stops working at sign-out.
create table if not exists public.device_keys (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  key_hash      text not null unique,
  label         text check (label is null or char_length(label) <= 60),
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz
);
create index if not exists device_keys_user on public.device_keys (user_id) where revoked_at is null;
alter table public.device_keys enable row level security;

-- 3. Exact undo -----------------------------------------------------------------------------
-- Deleting one of these rows keeps a copy for 30 days, so Undo puts back the very same
-- row (same id, time and note), and Apple Health can be told about the deletion.
create table if not exists public.deleted_items (
  id          uuid primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('water', 'weight', 'exercise', 'favorite')),
  data        jsonb not null,
  deleted_at  timestamptz not null default now()
);
create index if not exists deleted_items_user on public.deleted_items (user_id, deleted_at);
alter table public.deleted_items enable row level security;

create or replace function public.keep_deleted_item()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- When the whole account is being deleted, nothing is kept.
  if exists (select 1 from profiles where id = old.user_id) then
    insert into deleted_items (id, user_id, kind, data) values (old.id, old.user_id, tg_argv[0], to_jsonb(old))
    on conflict (id) do update set data = excluded.data, deleted_at = now();
  end if;
  return old;
end $$;
revoke all on function public.keep_deleted_item() from public, anon, authenticated;

drop trigger if exists water_keep_deleted on public.water_entries;
create trigger water_keep_deleted after delete on public.water_entries for each row execute function public.keep_deleted_item('water');
drop trigger if exists weight_keep_deleted on public.weight_entries;
create trigger weight_keep_deleted after delete on public.weight_entries for each row execute function public.keep_deleted_item('weight');
drop trigger if exists exercise_keep_deleted on public.exercise_entries;
create trigger exercise_keep_deleted after delete on public.exercise_entries for each row when (old.source = 'manual') execute function public.keep_deleted_item('exercise');
drop trigger if exists favorite_keep_deleted on public.favorite_foods;
create trigger favorite_keep_deleted after delete on public.favorite_foods for each row execute function public.keep_deleted_item('favorite');

alter table public.water_entries add column if not exists updated_at timestamptz not null default now();
drop trigger if exists water_updated_at on public.water_entries;
create trigger water_updated_at before update on public.water_entries for each row execute function public.set_updated_at();

-- Puts a deleted row back. Safe to repeat: restoring something that is already there succeeds.
create or replace function public.restore_deleted_item(p_user_id uuid, p_kind text, p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v deleted_items%rowtype;
  v_row jsonb;
begin
  delete from deleted_items where id = p_id and user_id = p_user_id and kind = p_kind returning * into v;
  if found then
    v_row := v.data || jsonb_build_object('updated_at', now());
    if p_kind = 'water' then
      insert into water_entries select * from jsonb_populate_record(null::water_entries, v_row) on conflict (id) do nothing;
    elsif p_kind = 'weight' then
      insert into weight_entries select * from jsonb_populate_record(null::weight_entries, v_row) on conflict (id) do nothing;
    elsif p_kind = 'exercise' then
      -- The imported workout it was linked to may be gone; linking is worked out again afterwards.
      insert into exercise_entries select * from jsonb_populate_record(null::exercise_entries, v_row || '{"matched_entry_id": null}'::jsonb) on conflict (id) do nothing;
    elsif p_kind = 'favorite' then
      insert into favorite_foods select * from jsonb_populate_record(null::favorite_foods, v_row) on conflict (id) do nothing;
    end if;
  end if;
  return case p_kind
    when 'water' then (select to_jsonb(t) from water_entries t where id = p_id and user_id = p_user_id)
    when 'weight' then (select to_jsonb(t) from weight_entries t where id = p_id and user_id = p_user_id)
    when 'exercise' then (select to_jsonb(t) from exercise_entries t where id = p_id and user_id = p_user_id)
    when 'favorite' then (select to_jsonb(t) from favorite_foods t where id = p_id and user_id = p_user_id)
  end;
end $$;
revoke all on function public.restore_deleted_item(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.restore_deleted_item(uuid, text, uuid) to service_role;

-- 4. Apple Health from the iPhone app --------------------------------------------------------
alter table public.health_integrations drop constraint if exists health_integrations_method_check;
alter table public.health_integrations add constraint health_integrations_method_check
  check (method in ('shortcut', 'personal_api', 'oauth', 'native'));
create index if not exists food_entries_user_updated on public.food_entries (user_id, updated_at);
