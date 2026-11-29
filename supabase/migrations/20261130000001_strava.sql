-- =============================================================================
-- Fuel: Strava integration (additive, non-destructive). Safe to run more than once.
--   * "strava" becomes a workout source, an integration provider and a primary source
--   * Integrations remember the provider-side account id (webhook → user lookup)
--   * Single-use OAuth state, a webhook event queue, and Strava retention markers
-- Existing Garmin, Apple Health and manual data is untouched.
-- =============================================================================

-- ---------------------------------------------------------------- source / provider checks
alter table public.exercise_entries drop constraint if exists exercise_entries_source_check;
alter table public.exercise_entries add constraint exercise_entries_source_check
  check (source in ('manual', 'apple_health', 'garmin', 'strava'));

alter table public.activity_settings drop constraint if exists activity_settings_primary_source_check;
alter table public.activity_settings add constraint activity_settings_primary_source_check
  check (primary_source in ('manual', 'apple_health', 'garmin', 'strava'));

alter table public.health_integrations drop constraint if exists health_integrations_provider_check;
alter table public.health_integrations add constraint health_integrations_provider_check
  check (provider in ('apple_health', 'garmin', 'strava'));
alter table public.health_integrations drop constraint if exists health_integrations_method_check;
alter table public.health_integrations add constraint health_integrations_method_check
  check (method in ('shortcut', 'personal_api', 'oauth'));

-- Provider-side account id (Strava athlete id). Not a secret; used to route webhook events.
alter table public.health_integrations add column if not exists external_account_id text;
create unique index if not exists health_integrations_provider_account
  on public.health_integrations (provider, external_account_id)
  where external_account_id is not null and status <> 'disconnected';

-- ---------------------------------------------------------------- workout provenance
-- Small, display-only details from the source (e.g. Strava sport type, device, upload id).
alter table public.exercise_entries
  add column if not exists source_meta jsonb,
  -- Strava API policy limits how long Strava data may be kept; rows past this are purged by cleanup.
  add column if not exists retain_until timestamptz;
create index if not exists exercise_entries_retain_until on public.exercise_entries (retain_until) where retain_until is not null;

-- ---------------------------------------------------------------- OAuth state (single use, short lived)
create table if not exists public.oauth_states (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  provider    text not null check (provider in ('strava')),
  state_hash  text not null unique,
  options     jsonb not null default '{}'::jsonb,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists oauth_states_expires on public.oauth_states (expires_at);
alter table public.oauth_states enable row level security;
-- No client policies: only the server (service role) reads or writes these.

-- ---------------------------------------------------------------- webhook event queue
-- Strava requires a response within 2 seconds, so events are stored first and processed after.
create table if not exists public.strava_webhook_events (
  id            bigint generated always as identity primary key,
  owner_id      text not null,
  object_type   text not null check (object_type in ('activity', 'athlete')),
  object_id     text not null,
  aspect_type   text not null check (aspect_type in ('create', 'update', 'delete')),
  updates       jsonb not null default '{}'::jsonb,
  event_time    timestamptz not null,
  received_at   timestamptz not null default now(),
  processed_at  timestamptz,
  attempts      integer not null default 0,
  last_error    text
);
create index if not exists strava_webhook_events_pending on public.strava_webhook_events (received_at) where processed_at is null;
create index if not exists strava_webhook_events_owner on public.strava_webhook_events (owner_id);
alter table public.strava_webhook_events enable row level security;
-- No client policies: server only.
