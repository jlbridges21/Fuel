import { handler, ok, requireUser } from "@/lib/api";
import { addDaysIso, todayIn } from "@/lib/dates";
import { createAdminClient } from "@/lib/supabase/server";
import { trainingPrefs } from "@/lib/training/server";

/** Training plan settings: calendar connection, upcoming sessions and the lifting schedule. */
export const GET = handler(async () => {
  const { profile, supabase } = await requireUser();
  const today = todayIn(profile.timezone);
  const [{ data: cal }, { data: sessions }] = await Promise.all([
    createAdminClient().from("training_calendars").select("provider, status, last_synced_at, last_error, created_at").eq("user_id", profile.id).maybeSingle(),
    supabase.from("training_sessions").select("local_date, start_at, title, kind, distance_km, duration_min, is_long").gte("local_date", today).lte("local_date", addDaysIso(today, 13)).order("local_date").limit(60),
  ]);
  return ok({
    calendar: cal ?? null,
    sessions: (sessions ?? []).map((s) => ({ ...s, distance_km: s.distance_km === null ? null : Number(s.distance_km), duration_min: s.duration_min === null ? null : Number(s.duration_min) })),
    prefs: trainingPrefs(profile),
    today,
  });
});
