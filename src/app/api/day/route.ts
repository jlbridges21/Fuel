import { z } from "zod";
import { check, handler, isoDate, ok, parseQuery, requireUser } from "@/lib/api";
import { addDaysIso, todayIn } from "@/lib/dates";
import { ENTRY_SELECT, hydrateEntries } from "@/lib/meals";
import { loggingStreak } from "@/lib/nutrition/trends";
import { openScans, scanViews } from "@/lib/scans";
import { createAdminClient } from "@/lib/supabase/server";
import { trainingDays } from "@/lib/training/server";

/** Everything the Home dashboard needs for one date, in one request. */
export const GET = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const { date } = parseQuery(req.url, z.object({ date: isoDate }));
  const today = todayIn(profile.timezone);

  const [entries, water, exercise, status, logged, imported, plan, lastWeight, integ, dups, scans] = await Promise.all([
    supabase.from("food_entries").select(ENTRY_SELECT).eq("local_date", date).is("deleted_at", null).order("logged_at"),
    supabase.from("water_entries").select("*").eq("local_date", date).order("logged_at"),
    supabase.from("exercise_entries").select("*").eq("local_date", date).order("logged_at"),
    supabase.from("daily_log_status").select("completed").eq("local_date", date).maybeSingle(),
    supabase
      .from("food_entries")
      .select("local_date")
      .gte("local_date", addDaysIso(today, -400))
      .is("deleted_at", null)
      .order("local_date", { ascending: false }) // the newest matter most: the API returns 1,000 at most
      .limit(5000),
    supabase.from("daily_activity").select("source, local_date, active_kcal, resting_kcal, steps, exercise_min, distance_km, synced_at").eq("local_date", date),
    supabase.from("daily_activity_plans").select("plan, dismissed, override_kcal").eq("local_date", date).maybeSingle(),
    supabase.from("weight_entries").select("weight_kg, local_date, source").eq("excluded", false).order("measured_at", { ascending: false }).limit(2),
    createAdminClient().from("health_integrations").select("provider, status, last_success_at, last_error").eq("user_id", profile.id),
    supabase.from("workout_duplicates").select("id, manual_id, imported_id, confidence, status, resolution, notified").eq("local_date", date),
    openScans(profile.id, date).then(scanViews).catch(() => []),
  ]);

  const loggedDates = new Set((check(logged) ?? []).map((r: { local_date: string }) => r.local_date));
  // Training today and tomorrow (calendar, lifting schedule, planned/done workouts) for training-aware macros.
  const tomorrow = addDaysIso(date, 1);
  const { data: tomorrowWorkouts } = await supabase.from("exercise_entries").select("local_date, activity, status, excluded, distance_km, duration_min").eq("local_date", tomorrow);
  const pool = [...(exercise.data ?? []), ...(tomorrowWorkouts ?? [])].map((w) => ({ local_date: w.local_date, activity: w.activity, status: w.status, excluded: Boolean(w.excluded), distance_km: numOrNull(w.distance_km), duration_min: numOrNull(w.duration_min) }));
  const training = await trainingDays(supabase, profile, date, date, pool).catch(() => new Map());
  return ok({
    date,
    today,
    entries: await hydrateEntries(supabase, check(entries) ?? []),
    water: (check(water) ?? []).map((w: { amount_ml: number }) => ({ ...w, amount_ml: Number(w.amount_ml) })),
    exercise: (check(exercise) ?? []).map((x: Record<string, unknown>) => ({ ...x, calories: numOrNull(x.calories), override_kcal: numOrNull(x.override_kcal), excluded: Boolean(x.excluded), duration_min: numOrNull(x.duration_min), distance_km: numOrNull(x.distance_km) })),
    imported: (imported.data ?? []).map((r) => ({ ...r, active_kcal: r.active_kcal === null ? null : Number(r.active_kcal), resting_kcal: r.resting_kcal === null ? null : Number(r.resting_kcal), exercise_min: r.exercise_min === null ? null : Number(r.exercise_min), distance_km: r.distance_km === null ? null : Number(r.distance_km) })),
    plan: plan.data ? { ...plan.data, override_kcal: numOrNull(plan.data.override_kcal) } : null,
    weights: (lastWeight.data ?? []).map((w) => ({ ...w, weight_kg: Number(w.weight_kg) })),
    integrations: (integ.data ?? []).map((i) => ({ provider: i.provider, status: i.status, last_success_at: i.last_success_at, error: Boolean(i.last_error) })),
    duplicates: dups.data ?? [],
    /** Photos being analyzed, or needing something from the person. */
    scans,
    completed: Boolean(status.data?.completed),
    loggedDates: [...loggedDates].filter((d) => d >= addDaysIso(date, -21) && d <= addDaysIso(date, 21)),
    streak: loggingStreak(loggedDates, today),
    training: { today: training.get(date) ?? null, tomorrow: training.get(tomorrow) ?? null },
  });
});

function numOrNull(v: unknown): number | null {
  return v === null || v === undefined ? null : Number(v);
}
