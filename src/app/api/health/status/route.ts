import { check, handler, ok, requireUser } from "@/lib/api";
import { appleHealthRetired, stravaEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/server";

/** Sanitized integration status for the signed-in user (never returns credentials). */
export const GET = handler(async () => {
  const { profile, supabase } = await requireUser();
  const admin = createAdminClient();
  const [integ, creds, latest, settings] = await Promise.all([
    admin.from("health_integrations").select("id, provider, method, status, credential_expires_at, last_success_at, last_attempt_at, last_error, created_at, capabilities").eq("user_id", profile.id),
    admin.from("health_sync_credentials").select("id, integration_id, token_hint, device_label, created_at, last_used_at, revoked_at").eq("user_id", profile.id).is("revoked_at", null),
    supabase.from("daily_activity").select("source, local_date, active_kcal, resting_kcal, steps, exercise_min, distance_km, synced_at").order("local_date", { ascending: false }).limit(10),
    supabase.from("activity_settings").select("*").order("effective_from"),
  ]);
  return ok({
    // Only non-sensitive capability flags leave the server.
    integrations: (check(integ) ?? []).map(({ capabilities, ...i }) => ({
      ...i,
      strava: i.provider === "strava" ? { includePrivate: Boolean(capabilities?.includePrivate), scope: capabilities?.scope ?? null, athleteFirstName: capabilities?.athleteFirstName ?? null } : undefined,
    })),
    credentials: check(creds) ?? [],
    latest: check(latest) ?? [],
    settings: check(settings) ?? [],
    shortcut: { url: process.env.FUEL_APPLE_HEALTH_SHORTCUT_URL?.startsWith("https://www.icloud.com/shortcuts/") ? process.env.FUEL_APPLE_HEALTH_SHORTCUT_URL : null, name: "Point & Eat Health Sync" },
    appUrl: process.env.NEXT_PUBLIC_APP_URL ?? null,
    strava: { available: stravaEnv.configured, retentionDays: stravaEnv.retentionDays },
    appleHealthRetired: appleHealthRetired(),
  });
});
