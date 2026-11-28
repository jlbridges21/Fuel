-- =============================================================================
-- Fuel — initial schema
-- Private nutrition tracking app for a handful of users.
-- All user-owned tables are protected by Row Level Security.
-- Platform/admin tables have RLS enabled with NO policies, so only the
-- server (service role) can touch them.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- True when the current request is made by a signed-in end user
-- (as opposed to the service role or a direct database session).
create or replace function public.is_end_user_request()
returns boolean language sql stable as $$
  select coalesce(auth.jwt() ->> 'role', '') = 'authenticated'
$$;

-- -----------------------------------------------------------------------------
-- Approved emails (private invitation / allowlist)
-- -----------------------------------------------------------------------------
create table public.approved_emails (
  email        text primary key check (email = lower(email)),
  grant_role   text not null default 'user' check (grant_role in ('user', 'super_admin')),
  status       text not null default 'approved' check (status in ('approved', 'revoked')),
  note         text,
  invited_by   uuid,
  invited_at   timestamptz,
  created_at   timestamptz not null default now()
);
alter table public.approved_emails enable row level security;

-- -----------------------------------------------------------------------------
-- Profiles
-- -----------------------------------------------------------------------------
create table public.profiles (
  id                    uuid primary key references auth.users (id) on delete cascade,
  email                 text not null,
  display_name          text,
  role                  text not null default 'user' check (role in ('user', 'super_admin')),
  status                text not null default 'active' check (status in ('active', 'disabled')),
  units                 text not null default 'imperial' check (units in ('imperial', 'metric')),
  theme                 text not null default 'system' check (theme in ('system', 'light', 'dark')),
  timezone              text not null default 'America/Chicago',
  onboarding_completed  boolean not null default false,
  -- Small, validated (by the app) bag of UI preferences
  preferences           jsonb not null default '{}'::jsonb,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
alter table public.profiles enable row level security;
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

create policy "profiles: read own" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "profiles: update own" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- End users may never change their own role, status or email through the API.
create or replace function public.protect_profile_columns()
returns trigger language plpgsql as $$
begin
  if public.is_end_user_request() then
    if new.role is distinct from old.role
       or new.status is distinct from old.status
       or new.email is distinct from old.email
       or new.id is distinct from old.id then
      raise exception 'Not allowed to modify protected profile fields' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger profiles_protect before update on public.profiles
  for each row execute function public.protect_profile_columns();

create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'super_admin' and status = 'active'
  )
$$;

-- Enforce the allowlist for ALL sign-ups (the anon key is public, so this
-- must live in the database, not only in the app).
create or replace function public.enforce_signup_allowlist()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_role text;
begin
  select grant_role into v_role
  from public.approved_emails
  where email = lower(new.email) and status = 'approved';

  if v_role is null then
    raise exception 'This email address has not been approved for Fuel.' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger on_auth_user_before_insert
  before insert on auth.users
  for each row execute function public.enforce_signup_allowlist();

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_role text;
begin
  select grant_role into v_role from public.approved_emails where email = lower(new.email);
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

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- Health profile (onboarding inputs)
-- -----------------------------------------------------------------------------
create table public.user_health_profiles (
  user_id              uuid primary key references public.profiles (id) on delete cascade,
  birth_date           date,
  sex                  text check (sex in ('male', 'female')),
  height_cm            numeric(6, 2) check (height_cm is null or (height_cm > 50 and height_cm < 260)),
  starting_weight_kg   numeric(7, 3) check (starting_weight_kg is null or (starting_weight_kg > 20 and starting_weight_kg < 400)),
  target_weight_kg     numeric(7, 3) check (target_weight_kg is null or (target_weight_kg > 20 and target_weight_kg < 400)),
  activity_level       text check (activity_level in ('sedentary', 'light', 'moderate', 'very', 'extreme')),
  goal                 text check (goal in ('lose', 'maintain', 'gain_muscle', 'recomp', 'performance', 'custom')),
  rate_kg_per_week     numeric(4, 2) check (rate_kg_per_week is null or (rate_kg_per_week >= 0 and rate_kg_per_week <= 1)),
  exercise_days_per_week smallint check (exercise_days_per_week is null or exercise_days_per_week between 0 and 14),
  dietary_preferences  text[] not null default '{}',
  protein_priority     text not null default 'standard' check (protein_priority in ('standard', 'high')),
  updated_at           timestamptz not null default now()
);
alter table public.user_health_profiles enable row level security;
create trigger uhp_updated_at before update on public.user_health_profiles
  for each row execute function public.set_updated_at();
create policy "uhp: own" on public.user_health_profiles
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- Nutrition goals (versioned by effective date — history is preserved)
-- -----------------------------------------------------------------------------
create table public.nutrition_goals (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.profiles (id) on delete cascade,
  effective_from     date not null,
  calories           numeric(7, 1) not null check (calories >= 0 and calories <= 10000),
  protein_g          numeric(6, 1) not null check (protein_g >= 0 and protein_g <= 1000),
  carbs_g            numeric(6, 1) not null check (carbs_g >= 0 and carbs_g <= 2000),
  fat_g              numeric(6, 1) not null check (fat_g >= 0 and fat_g <= 1000),
  fiber_g            numeric(6, 1) check (fiber_g is null or (fiber_g >= 0 and fiber_g <= 200)),
  water_ml           numeric(7, 1) check (water_ml is null or (water_ml >= 0 and water_ml <= 15000)),
  sugar_max_g        numeric(6, 1),
  sat_fat_max_g      numeric(6, 1),
  sodium_max_mg      numeric(7, 1),
  cholesterol_max_mg numeric(7, 1),
  macro_mode         text not null default 'auto' check (macro_mode in ('auto', 'grams', 'percent')),
  -- Optional day-of-week overrides: {"1": {"calories":2800,"protein_g":..}, ...} (0 = Sunday)
  day_overrides      jsonb not null default '{}'::jsonb,
  weekly_budget_enabled   boolean not null default false,
  exercise_adjust_enabled boolean not null default false,
  source             text not null default 'manual' check (source in ('calculated', 'manual', 'recommendation')),
  created_at         timestamptz not null default now(),
  unique (user_id, effective_from)
);
create index nutrition_goals_user_date on public.nutrition_goals (user_id, effective_from desc);
alter table public.nutrition_goals enable row level security;
create policy "goals: own" on public.nutrition_goals
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- Food log
-- -----------------------------------------------------------------------------
create table public.food_entries (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.profiles (id) on delete cascade,
  client_request_id  uuid not null,
  name               text not null check (char_length(name) between 1 and 200),
  description        text check (description is null or char_length(description) <= 2000),
  logged_at          timestamptz not null,
  local_date         date not null,
  timezone           text not null,
  meal_type          text not null check (meal_type in ('breakfast', 'lunch', 'dinner', 'snack')),
  method             text not null check (method in ('photo', 'label', 'text', 'voice', 'search', 'manual', 'favorite', 'repeat', 'barcode')),
  serving_multiplier numeric(10, 4) not null default 1 check (serving_multiplier > 0 and serving_multiplier <= 50),
  source             text not null default 'ai' check (source in ('ai', 'label', 'usda', 'product_db', 'user', 'mixed')),
  confidence         text check (confidence in ('high', 'medium', 'low')),
  ai_meta            jsonb not null default '{}'::jsonb,
  notes              text check (notes is null or char_length(notes) <= 2000),
  version            integer not null default 1,
  previous_snapshot  jsonb,
  deleted_at         timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (user_id, client_request_id)
);
create index food_entries_user_date on public.food_entries (user_id, local_date) where deleted_at is null;
create index food_entries_user_logged on public.food_entries (user_id, logged_at desc) where deleted_at is null;
alter table public.food_entries enable row level security;
create trigger food_entries_updated_at before update on public.food_entries
  for each row execute function public.set_updated_at();
create policy "entries: own" on public.food_entries
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table public.food_entry_ingredients (
  id              uuid primary key default gen_random_uuid(),
  entry_id        uuid not null references public.food_entries (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  position        smallint not null default 0,
  name            text not null check (char_length(name) between 1 and 200),
  quantity        numeric(12, 4) not null check (quantity > 0),
  unit            text not null check (char_length(unit) between 1 and 40),
  grams           numeric(12, 4) check (grams is null or grams >= 0),
  -- Nutrients for `quantity` of this ingredient (before the entry serving multiplier).
  -- NULL means unknown — never treat as zero.
  calories        numeric(12, 4) check (calories is null or calories >= 0),
  protein_g       numeric(12, 4) check (protein_g is null or protein_g >= 0),
  carbs_g         numeric(12, 4) check (carbs_g is null or carbs_g >= 0),
  fat_g           numeric(12, 4) check (fat_g is null or fat_g >= 0),
  fiber_g         numeric(12, 4) check (fiber_g is null or fiber_g >= 0),
  sugar_g         numeric(12, 4) check (sugar_g is null or sugar_g >= 0),
  sat_fat_g       numeric(12, 4) check (sat_fat_g is null or sat_fat_g >= 0),
  sodium_mg       numeric(12, 4) check (sodium_mg is null or sodium_mg >= 0),
  cholesterol_mg  numeric(12, 4) check (cholesterol_mg is null or cholesterol_mg >= 0),
  source          text not null default 'ai' check (source in ('ai', 'label', 'usda', 'product_db', 'user')),
  external_id     text,
  confidence      text check (confidence in ('high', 'medium', 'low')),
  is_assumed      boolean not null default false,
  preparation     text,
  note            text,
  -- Optional per-100 g reference values from a database (used for exact re-scaling)
  ref_per_100g    jsonb
);
create index ingredients_entry on public.food_entry_ingredients (entry_id, position);
create index ingredients_user on public.food_entry_ingredients (user_id);
alter table public.food_entry_ingredients enable row level security;
create policy "ingredients: own" on public.food_entry_ingredients
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.food_entries e where e.id = entry_id and e.user_id = (select auth.uid()))
  );

create table public.food_entry_photos (
  id            uuid primary key default gen_random_uuid(),
  entry_id      uuid references public.food_entries (id) on delete set null,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  storage_path  text not null unique,
  bytes         integer,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default (now() + interval '90 days'),
  deleted_at    timestamptz
);
create index photos_entry on public.food_entry_photos (entry_id) where deleted_at is null;
create index photos_expiry on public.food_entry_photos (expires_at) where deleted_at is null;
alter table public.food_entry_photos enable row level security;
create policy "photos: own" on public.food_entry_photos
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Derived totals: the single source of truth for an entry's nutrition.
-- security_invoker => RLS of the underlying tables applies.
create or replace view public.food_entry_totals
with (security_invoker = true) as
select
  e.id as entry_id,
  e.user_id,
  e.local_date,
  sum(i.calories)       * e.serving_multiplier as calories,
  sum(i.protein_g)      * e.serving_multiplier as protein_g,
  sum(i.carbs_g)        * e.serving_multiplier as carbs_g,
  sum(i.fat_g)          * e.serving_multiplier as fat_g,
  sum(i.fiber_g)        * e.serving_multiplier as fiber_g,
  sum(i.sugar_g)        * e.serving_multiplier as sugar_g,
  sum(i.sat_fat_g)      * e.serving_multiplier as sat_fat_g,
  sum(i.sodium_mg)      * e.serving_multiplier as sodium_mg,
  sum(i.cholesterol_mg) * e.serving_multiplier as cholesterol_mg,
  count(i.id) as ingredient_count,
  count(i.id) filter (where i.calories is null) as unknown_calories,
  count(i.id) filter (where i.fiber_g is null or i.sugar_g is null or i.sat_fat_g is null
                       or i.sodium_mg is null or i.cholesterol_mg is null) as unknown_secondary
from public.food_entries e
left join public.food_entry_ingredients i on i.entry_id = e.id
where e.deleted_at is null
group by e.id;

-- Atomic save of an entry and its ingredients (create or update with an
-- optimistic version check). Runs as the caller, so RLS still applies.
create or replace function public.save_food_entry(p_entry jsonb, p_ingredients jsonb, p_expected_version integer default null)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_existing public.food_entries%rowtype;
  v_version integer;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  v_id := nullif(p_entry ->> 'id', '')::uuid;

  if v_id is null then
    -- Idempotent create keyed on client_request_id
    select * into v_existing from public.food_entries
    where user_id = v_uid and client_request_id = (p_entry ->> 'client_request_id')::uuid;
    if found then
      return jsonb_build_object('id', v_existing.id, 'version', v_existing.version, 'duplicate', true);
    end if;

    insert into public.food_entries (
      user_id, client_request_id, name, description, logged_at, local_date, timezone, meal_type,
      method, serving_multiplier, source, confidence, ai_meta, notes
    ) values (
      v_uid,
      (p_entry ->> 'client_request_id')::uuid,
      p_entry ->> 'name',
      p_entry ->> 'description',
      (p_entry ->> 'logged_at')::timestamptz,
      (p_entry ->> 'local_date')::date,
      p_entry ->> 'timezone',
      p_entry ->> 'meal_type',
      p_entry ->> 'method',
      coalesce((p_entry ->> 'serving_multiplier')::numeric, 1),
      coalesce(p_entry ->> 'source', 'ai'),
      p_entry ->> 'confidence',
      coalesce(p_entry -> 'ai_meta', '{}'::jsonb),
      p_entry ->> 'notes'
    )
    returning id, version into v_id, v_version;
  else
    select * into v_existing from public.food_entries
    where id = v_id and user_id = v_uid and deleted_at is null
    for update;
    if not found then
      raise exception 'Entry not found' using errcode = 'P0002';
    end if;
    if p_expected_version is not null and v_existing.version <> p_expected_version then
      raise exception 'Version conflict' using errcode = '40001';
    end if;

    update public.food_entries set
      name               = coalesce(p_entry ->> 'name', name),
      description        = case when p_entry ? 'description' then p_entry ->> 'description' else description end,
      logged_at          = coalesce((p_entry ->> 'logged_at')::timestamptz, logged_at),
      local_date         = coalesce((p_entry ->> 'local_date')::date, local_date),
      timezone           = coalesce(p_entry ->> 'timezone', timezone),
      meal_type          = coalesce(p_entry ->> 'meal_type', meal_type),
      serving_multiplier = coalesce((p_entry ->> 'serving_multiplier')::numeric, serving_multiplier),
      source             = coalesce(p_entry ->> 'source', source),
      confidence         = case when p_entry ? 'confidence' then p_entry ->> 'confidence' else confidence end,
      ai_meta            = coalesce(p_entry -> 'ai_meta', ai_meta),
      notes              = case when p_entry ? 'notes' then p_entry ->> 'notes' else notes end,
      previous_snapshot  = case when p_entry ? 'previous_snapshot' then p_entry -> 'previous_snapshot' else previous_snapshot end,
      version            = version + 1
    where id = v_id
    returning version into v_version;
  end if;

  if p_ingredients is not null then
    delete from public.food_entry_ingredients where entry_id = v_id;
    insert into public.food_entry_ingredients (
      entry_id, user_id, position, name, quantity, unit, grams,
      calories, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg, cholesterol_mg,
      source, external_id, confidence, is_assumed, preparation, note, ref_per_100g
    )
    select
      v_id, v_uid, (ord - 1)::smallint,
      x ->> 'name',
      (x ->> 'quantity')::numeric,
      x ->> 'unit',
      (x ->> 'grams')::numeric,
      (x ->> 'calories')::numeric,
      (x ->> 'protein_g')::numeric,
      (x ->> 'carbs_g')::numeric,
      (x ->> 'fat_g')::numeric,
      (x ->> 'fiber_g')::numeric,
      (x ->> 'sugar_g')::numeric,
      (x ->> 'sat_fat_g')::numeric,
      (x ->> 'sodium_mg')::numeric,
      (x ->> 'cholesterol_mg')::numeric,
      coalesce(x ->> 'source', 'ai'),
      x ->> 'external_id',
      x ->> 'confidence',
      coalesce((x ->> 'is_assumed')::boolean, false),
      x ->> 'preparation',
      x ->> 'note',
      x -> 'ref_per_100g'
    from jsonb_array_elements(p_ingredients) with ordinality as t(x, ord);
  end if;

  return jsonb_build_object('id', v_id, 'version', v_version, 'duplicate', false);
end $$;

-- -----------------------------------------------------------------------------
-- Favorites (snapshot of nutrition, independent of later edits)
-- -----------------------------------------------------------------------------
create table public.favorite_foods (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 200),
  description   text,
  kind          text not null default 'meal' check (kind in ('food', 'meal', 'product', 'beverage', 'recipe')),
  meal_type     text check (meal_type in ('breakfast', 'lunch', 'dinner', 'snack')),
  source        text not null default 'user' check (source in ('ai', 'label', 'usda', 'product_db', 'user', 'mixed')),
  ingredients   jsonb not null check (jsonb_typeof(ingredients) = 'array'),
  is_quick_log  boolean not null default false,
  use_count     integer not null default 0,
  last_used_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index favorites_user on public.favorite_foods (user_id, last_used_at desc nulls last);
alter table public.favorite_foods enable row level security;
create trigger favorites_updated_at before update on public.favorite_foods
  for each row execute function public.set_updated_at();
create policy "favorites: own" on public.favorite_foods
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- Water, weight, measurements, progress photos, exercise, daily status
-- -----------------------------------------------------------------------------
create table public.water_entries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  amount_ml   numeric(8, 2) not null check (amount_ml > 0 and amount_ml <= 5000),
  logged_at   timestamptz not null default now(),
  local_date  date not null,
  created_at  timestamptz not null default now()
);
create index water_user_date on public.water_entries (user_id, local_date);
alter table public.water_entries enable row level security;
create policy "water: own" on public.water_entries
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table public.weight_entries (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  weight_kg    numeric(7, 3) not null check (weight_kg > 20 and weight_kg < 400),
  measured_at  timestamptz not null,
  local_date   date not null,
  note         text check (note is null or char_length(note) <= 500),
  created_at   timestamptz not null default now()
);
create index weight_user_date on public.weight_entries (user_id, measured_at);
alter table public.weight_entries enable row level security;
create policy "weight: own" on public.weight_entries
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table public.body_measurements (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  kind         text not null check (char_length(kind) between 1 and 40),
  value_cm     numeric(7, 2) not null check (value_cm > 0 and value_cm < 400),
  measured_on  date not null,
  note         text check (note is null or char_length(note) <= 500),
  created_at   timestamptz not null default now()
);
create index measurements_user on public.body_measurements (user_id, kind, measured_on);
alter table public.body_measurements enable row level security;
create policy "measurements: own" on public.body_measurements
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table public.progress_photos (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  storage_path  text not null unique,
  view          text not null check (view in ('front', 'side', 'back', 'other')),
  taken_on      date not null,
  note          text check (note is null or char_length(note) <= 500),
  bytes         integer,
  created_at    timestamptz not null default now()
);
create index progress_photos_user on public.progress_photos (user_id, taken_on desc);
alter table public.progress_photos enable row level security;
create policy "progress photos: own" on public.progress_photos
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table public.exercise_entries (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  activity        text not null check (activity in ('walking', 'running', 'cycling', 'strength', 'swimming', 'sports', 'other')),
  duration_min    numeric(6, 1) check (duration_min is null or (duration_min > 0 and duration_min <= 1440)),
  distance_km     numeric(7, 3) check (distance_km is null or (distance_km >= 0 and distance_km <= 1000)),
  calories        numeric(7, 1) check (calories is null or (calories >= 0 and calories <= 10000)),
  calories_source text not null default 'manual' check (calories_source in ('manual', 'estimate')),
  logged_at       timestamptz not null,
  local_date      date not null,
  note            text check (note is null or char_length(note) <= 500),
  created_at      timestamptz not null default now()
);
create index exercise_user_date on public.exercise_entries (user_id, local_date);
alter table public.exercise_entries enable row level security;
create policy "exercise: own" on public.exercise_entries
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table public.daily_log_status (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  local_date  date not null,
  completed   boolean not null default true,
  updated_at  timestamptz not null default now(),
  primary key (user_id, local_date)
);
alter table public.daily_log_status enable row level security;
create policy "daily status: own" on public.daily_log_status
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- Food memory (simple, editable preferences)
-- -----------------------------------------------------------------------------
create table public.user_food_preferences (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  category    text not null check (category in ('brand', 'beverage', 'preparation', 'portion', 'dietary', 'other')),
  value       text not null check (char_length(value) between 1 and 300),
  status      text not null default 'active' check (status in ('active', 'suggested')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index food_prefs_user on public.user_food_preferences (user_id, status);
alter table public.user_food_preferences enable row level security;
create trigger food_prefs_updated_at before update on public.user_food_preferences
  for each row execute function public.set_updated_at();
create policy "food prefs: own" on public.user_food_preferences
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- Coach
-- -----------------------------------------------------------------------------
create table public.coach_conversations (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  title       text not null default 'New conversation',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index coach_conv_user on public.coach_conversations (user_id, updated_at desc);
alter table public.coach_conversations enable row level security;
create trigger coach_conv_updated_at before update on public.coach_conversations
  for each row execute function public.set_updated_at();
create policy "coach conv: own" on public.coach_conversations
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table public.coach_messages (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references public.coach_conversations (id) on delete cascade,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  role             text not null check (role in ('user', 'assistant')),
  content          text not null check (char_length(content) <= 20000),
  created_at       timestamptz not null default now()
);
create index coach_msg_conv on public.coach_messages (conversation_id, created_at);
alter table public.coach_messages enable row level security;
create policy "coach msg: own" on public.coach_messages
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.coach_conversations c where c.id = conversation_id and c.user_id = (select auth.uid()))
  );

-- -----------------------------------------------------------------------------
-- Weekly summaries & adaptive recommendations
-- -----------------------------------------------------------------------------
create table public.weekly_summaries (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  week_start    date not null,
  stats         jsonb not null,
  narrative     text,
  ai_generated  boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (user_id, week_start)
);
alter table public.weekly_summaries enable row level security;
create trigger weekly_summaries_updated_at before update on public.weekly_summaries
  for each row execute function public.set_updated_at();
create policy "weekly: read own" on public.weekly_summaries
  for select to authenticated using (user_id = (select auth.uid()));
create policy "weekly: delete own" on public.weekly_summaries
  for delete to authenticated using (user_id = (select auth.uid()));

create table public.nutrition_recommendations (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles (id) on delete cascade,
  kind           text not null default 'calories' check (kind in ('calories')),
  current_value  numeric(7, 1) not null,
  proposed_value numeric(7, 1) not null,
  reason         text not null,
  period_start   date not null,
  period_end     date not null,
  status         text not null default 'pending' check (status in ('pending', 'accepted', 'dismissed')),
  created_at     timestamptz not null default now(),
  resolved_at    timestamptz
);
create unique index recs_one_pending on public.nutrition_recommendations (user_id) where status = 'pending';
alter table public.nutrition_recommendations enable row level security;
create policy "recs: own" on public.nutrition_recommendations
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- Notifications
-- -----------------------------------------------------------------------------
create table public.push_subscriptions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  endpoint        text not null unique,
  p256dh          text not null,
  auth            text not null,
  user_agent      text,
  created_at      timestamptz not null default now(),
  last_success_at timestamptz,
  failure_count   integer not null default 0
);
create index push_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
create policy "push: own" on public.push_subscriptions
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table public.notification_preferences (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('breakfast', 'lunch', 'dinner', 'water', 'weigh_in', 'weekly_summary')),
  enabled     boolean not null default false,
  time_local  time not null,
  days        smallint[] not null default '{0,1,2,3,4,5,6}',
  updated_at  timestamptz not null default now(),
  primary key (user_id, kind)
);
alter table public.notification_preferences enable row level security;
create policy "notif prefs: own" on public.notification_preferences
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Server-only tables below (RLS on, no policies) ------------------------------

create table public.notification_delivery_log (
  id              bigint generated always as identity primary key,
  user_id         uuid references public.profiles (id) on delete cascade,
  kind            text not null,
  occurrence_key  text not null,
  status          text not null check (status in ('sent', 'failed', 'skipped')),
  detail          text,
  created_at      timestamptz not null default now(),
  unique (user_id, kind, occurrence_key)
);
alter table public.notification_delivery_log enable row level security;

create table public.nutrition_cache (
  cache_key    text primary key,
  source       text not null check (source in ('usda', 'off')),
  data         jsonb not null,
  fetched_at   timestamptz not null default now(),
  expires_at   timestamptz not null
);
create index nutrition_cache_expiry on public.nutrition_cache (expires_at);
alter table public.nutrition_cache enable row level security;

create table public.app_settings (
  id          smallint primary key default 1 check (id = 1),
  settings    jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);
alter table public.app_settings enable row level security;
insert into public.app_settings (id, settings) values (1, '{}'::jsonb) on conflict do nothing;

create table public.ai_model_pricing (
  id                     bigint generated always as identity primary key,
  provider               text not null check (provider in ('anthropic', 'openai')),
  model                  text not null,
  input_per_mtok         numeric(12, 6) not null default 0,
  output_per_mtok        numeric(12, 6) not null default 0,
  cached_input_per_mtok  numeric(12, 6) not null default 0,
  audio_per_minute       numeric(12, 6) not null default 0,
  effective_from         date not null default current_date,
  source_note            text,
  created_at             timestamptz not null default now(),
  unique (provider, model, effective_from)
);
alter table public.ai_model_pricing enable row level security;

insert into public.ai_model_pricing (provider, model, input_per_mtok, output_per_mtok, cached_input_per_mtok, audio_per_minute, effective_from, source_note) values
  ('anthropic', 'claude-haiku-5-5',  0.10,  0.50, 0.01,  0, '2026-11-01', 'Anthropic API pricing (prompts <=100K tokens), verified 2026-11'),
  ('anthropic', 'claude-sonnet-5-5', 2.00, 10.00, 0.10,  0, '2026-11-01', 'Anthropic API pricing, verified 2026-11'),
  ('anthropic', 'claude-opus-5-5',   4.00, 20.00, 0.20,  0, '2026-11-01', 'Anthropic API pricing, verified 2026-11'),
  ('openai',    'gpt-5-nano',        0.05,  0.40, 0.005, 0, '2026-11-01', 'Third-party trackers, Nov 2026 — verify on openai.com/api/pricing'),
  ('openai',    'gpt-5-mini',        0.25,  2.00, 0.025, 0, '2026-11-01', 'Third-party trackers, Nov 2026 — verify on openai.com/api/pricing'),
  ('openai',    'gpt-4o-mini-transcribe', 1.25, 5.00, 0, 0.003, '2026-11-01', 'Approx. $0.003/min audio; verify on openai.com/api/pricing');

create table public.ai_usage_logs (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid references public.profiles (id) on delete set null,
  request_id          uuid not null,
  feature             text not null check (feature in ('photo', 'label', 'text', 'correction', 'transcription', 'coach', 'weekly_summary', 'other')),
  provider            text not null,
  model               text not null,
  status              text not null default 'pending' check (status in ('pending', 'success', 'error', 'blocked')),
  input_tokens        integer,
  output_tokens       integer,
  cached_input_tokens integer,
  image_count         smallint,
  audio_seconds       numeric(8, 2),
  estimated_cost_usd  numeric(14, 8) not null default 0,
  reserved_cost_usd   numeric(14, 8) not null default 0,
  currency            text not null default 'USD',
  pricing_id          bigint references public.ai_model_pricing (id),
  pricing_snapshot    jsonb,
  duration_ms         integer,
  error_category      text,
  created_at          timestamptz not null default now(),
  completed_at        timestamptz
);
create index ai_usage_created on public.ai_usage_logs (created_at desc);
create index ai_usage_user_created on public.ai_usage_logs (user_id, created_at desc);
alter table public.ai_usage_logs enable row level security;

create table public.app_error_logs (
  id           bigint generated always as identity primary key,
  category     text not null check (category in ('ai', 'nutrition_db', 'upload', 'notification', 'cleanup', 'app')),
  message      text not null,
  request_id   text,
  user_id      uuid references public.profiles (id) on delete set null,
  detail       jsonb,
  created_at   timestamptz not null default now()
);
create index app_errors_created on public.app_error_logs (created_at desc);
alter table public.app_error_logs enable row level security;

create table public.maintenance_runs (
  job          text primary key,
  last_run_at  timestamptz,
  last_success_at timestamptz,
  detail       jsonb
);
alter table public.maintenance_runs enable row level security;

-- Atomically reserve AI budget before calling a provider.
-- Accounts for in-flight requests (pending rows) to avoid overspending under
-- concurrency, and applies lightweight per-user throttling.
create or replace function public.reserve_ai_budget(
  p_user_id uuid,
  p_request_id uuid,
  p_feature text,
  p_provider text,
  p_model text,
  p_estimated_cost numeric,
  p_monthly_budget numeric,
  p_hard_limit boolean,
  p_per_minute_limit integer,
  p_per_hour_limit integer
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_month_start timestamptz := date_trunc('month', now() at time zone 'utc') at time zone 'utc';
  v_spent numeric;
  v_pending numeric;
  v_minute integer;
  v_hour integer;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('fuel_ai_budget'));

  select count(*) into v_minute from ai_usage_logs
   where user_id = p_user_id and created_at > now() - interval '1 minute';
  select count(*) into v_hour from ai_usage_logs
   where user_id = p_user_id and created_at > now() - interval '1 hour';
  if v_minute >= p_per_minute_limit or v_hour >= p_per_hour_limit then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;

  select coalesce(sum(estimated_cost_usd), 0) into v_spent from ai_usage_logs
   where created_at >= v_month_start and status in ('success', 'error');
  -- Pending reservations younger than 10 minutes count against the budget
  select coalesce(sum(reserved_cost_usd), 0) into v_pending from ai_usage_logs
   where created_at >= v_month_start and status = 'pending' and created_at > now() - interval '10 minutes';

  if p_hard_limit and (v_spent + v_pending + p_estimated_cost) > p_monthly_budget then
    insert into ai_usage_logs (user_id, request_id, feature, provider, model, status, error_category, completed_at)
    values (p_user_id, p_request_id, p_feature, p_provider, p_model, 'blocked', 'budget', now());
    return jsonb_build_object('ok', false, 'reason', 'budget', 'spent', v_spent);
  end if;

  insert into ai_usage_logs (user_id, request_id, feature, provider, model, status, reserved_cost_usd)
  values (p_user_id, p_request_id, p_feature, p_provider, p_model, 'pending', p_estimated_cost)
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id, 'spent', v_spent + v_pending);
end $$;

revoke all on function public.reserve_ai_budget from public, anon, authenticated;

-- Pending reservations that never completed (crash/timeout) are closed out.
create or replace function public.expire_stale_ai_reservations()
returns integer language sql security definer set search_path = public as $$
  with u as (
    update ai_usage_logs
       set status = 'error', error_category = 'abandoned', completed_at = now()
     where status = 'pending' and created_at < now() - interval '15 minutes'
    returning 1
  ) select count(*)::integer from u
$$;
revoke all on function public.expire_stale_ai_reservations from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Storage: private buckets with per-user folders ({user_id}/...)
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('meal-photos', 'meal-photos', false, 5242880, array['image/jpeg', 'image/webp', 'image/png']),
  ('progress-photos', 'progress-photos', false, 5242880, array['image/jpeg', 'image/webp', 'image/png'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "meal photos: read own" on storage.objects
  for select to authenticated
  using (bucket_id = 'meal-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "meal photos: upload own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'meal-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "meal photos: delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'meal-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "progress photos: read own" on storage.objects
  for select to authenticated
  using (bucket_id = 'progress-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "progress photos: upload own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'progress-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "progress photos: delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'progress-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
