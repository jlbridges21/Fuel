import { z } from "zod";
import { handler, ok, parseQuery, requireUser } from "@/lib/api";
import { countedWorkouts, settingsForDate, workoutNetKcal } from "@/lib/activity/adjust";
import { addDaysIso, dateRange, todayIn } from "@/lib/dates";
import { adjustmentFor, bodyKgOn, loadActivityContext } from "@/lib/health/context";

/**
 * Activity analytics for a period. Every number comes from stored data and the
 * same adjustment engine as Home; unknown metrics are null (never 0).
 */
export const GET = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const { days } = parseQuery(req.url, z.object({ days: z.coerce.number().int().min(7).max(365).default(30) }));
  const end = todayIn(profile.timezone);
  const start = addDaysIso(end, -(days - 1));
  const [ctx, food] = await Promise.all([loadActivityContext(supabase, start, end, { profile }), supabase.from("food_entry_totals").select("local_date, calories").gte("local_date", start).lte("local_date", end).limit(20000)]);
  const eaten = new Map<string, number>();
  for (const r of food.data ?? []) if (r.calories !== null) eaten.set(r.local_date, (eaten.get(r.local_date) ?? 0) + Number(r.calories));

  const series = dateRange(start, end).map((date) => {
    const s = settingsForDate(ctx.settings, date);
    const imp = s.primary_source !== "manual" ? ctx.imported.find((r) => r.local_date === date && r.source === s.primary_source) : ctx.imported.find((r) => r.local_date === date);
    const adj = adjustmentFor(ctx, date);
    const kg = bodyKgOn(ctx, date);
    const done = countedWorkouts(
      ctx.workouts.filter((w) => w.local_date === date),
      s.primary_source,
    ).filter((w) => w.status === "completed");
    const kcals = done.map((w) => workoutNetKcal(w, kg).kcal);
    const known = kcals.filter((k): k is number => k !== null);
    const minutes = done.map((w) => w.duration_min).filter((m): m is number => m !== null && m !== undefined);
    return {
      date,
      source: imp?.source ?? null,
      active_kcal: imp?.active_kcal ?? null,
      steps: imp?.steps ?? null,
      workouts: done.length,
      workout_kcal: known.length ? Math.round(known.reduce((a, k) => a + k, 0)) : null,
      workout_min: minutes.length ? Math.round(minutes.reduce((a, m) => a + m, 0)) : null,
      activities: [...new Set(done.map((w) => w.activity))],
      adjustment: adj?.total ?? 0,
      adjustment_planned: adj?.planned ?? 0,
      basis: adj?.basis ?? "none",
      base_calories: adj?.base.calories ?? null,
      adjusted_calories: adj?.adjusted.calories ?? null,
      eaten: eaten.has(date) ? Math.round(eaten.get(date)!) : null,
    };
  });

  // Every workout in the period (excluded and planned ones too, so they can be managed).
  const workouts = [...ctx.workouts]
    .filter((w) => w.status !== "cancelled")
    .sort((a, b) => b.logged_at.localeCompare(a.logged_at))
    .map((w) => {
      const s = settingsForDate(ctx.settings, w.local_date);
      const counted = countedWorkouts(
        ctx.workouts.filter((x) => x.local_date === w.local_date),
        s.primary_source,
      ).some((x) => x.id === w.id);
      const kg = bodyKgOn(ctx, w.local_date);
      const net = workoutNetKcal(w, kg);
      return { body_kg: kg, matched_entry_id: w.matched_entry_id ?? null, id: w.id, local_date: w.local_date, logged_at: w.logged_at, activity: w.activity, status: w.status, source: w.source, external_id: w.external_id ?? null, source_meta: w.source_meta ?? null, duration_min: w.duration_min, distance_km: w.distance_km, calories: w.calories, calories_source: w.calories_source ?? null, override_kcal: w.override_kcal ?? null, excluded: Boolean(w.excluded), counted, net_kcal: net.kcal, basis: net.basis };
    });

  const nums = (k: "active_kcal" | "steps") => series.map((d) => d[k]).filter((v): v is number => v !== null);
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, x) => a + x, 0) / xs.length) : null);
  const completed = workouts.filter((w) => w.status === "completed" && w.counted);
  const known = completed.map((w) => w.net_kcal).filter((k): k is number => k !== null);
  const dist = (acts: string[]) => {
    const xs = completed.filter((w) => acts.includes(w.activity) && w.distance_km !== null).map((w) => w.distance_km as number);
    return xs.length ? Math.round(xs.reduce((a, x) => a + x, 0) * 10) / 10 : null;
  };
  const adjusted = series.filter((d) => d.adjustment > 0);
  return ok({
    start,
    end,
    series,
    workouts,
    summary: {
      workouts: completed.length,
      workoutDays: new Set(completed.map((w) => w.local_date)).size,
      workoutKcal: known.length ? Math.round(known.reduce((a, k) => a + k, 0)) : null,
      avgWorkoutKcal: avg(known),
      workoutMin: completed.some((w) => w.duration_min !== null) ? Math.round(completed.reduce((a, w) => a + (w.duration_min ?? 0), 0)) : null,
      runWalkKm: dist(["running", "walking", "hiking"]),
      avgActive: avg(nums("active_kcal")),
      activeDays: nums("active_kcal").length,
      avgSteps: avg(nums("steps")),
      stepDays: nums("steps").length,
      daysAdjusted: adjusted.length,
      avgAdjustment: avg(adjusted.map((d) => d.adjustment)),
      totalAdjustment: adjusted.reduce((a, d) => a + d.adjustment, 0),
    },
  });
});
