import { z } from "zod";
import { handler, ok, parseQuery, requireUser } from "@/lib/api";
import { settingsForDate } from "@/lib/activity/adjust";
import { addDaysIso, dateRange, todayIn } from "@/lib/dates";
import { adjustmentFor, loadActivityContext } from "@/lib/health/context";

/** Activity over time: primary-source daily totals, workouts and the adjustment that applied each day. */
export const GET = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const { days } = parseQuery(req.url, z.object({ days: z.coerce.number().int().min(7).max(365).default(30) }));
  const end = todayIn(profile.timezone);
  const start = addDaysIso(end, -(days - 1));
  const ctx = await loadActivityContext(supabase, start, end);
  const series = dateRange(start, end).map((date) => {
    const s = settingsForDate(ctx.settings, date);
    const src = s.primary_source === "manual" ? null : s.primary_source;
    const imp = src ? ctx.imported.find((r) => r.local_date === date && r.source === src) : ctx.imported.find((r) => r.local_date === date);
    const adj = adjustmentFor(ctx, date);
    const wos = ctx.workouts.filter((w) => w.local_date === date && w.status === "completed" && !w.matched_entry_id);
    return {
      date,
      source: imp?.source ?? null,
      active_kcal: imp?.active_kcal ?? null,
      resting_kcal: imp?.resting_kcal ?? null,
      steps: imp?.steps ?? null,
      exercise_min: imp?.exercise_min ?? (wos.length ? wos.reduce((a, w) => a + (w.duration_min ?? 0), 0) : null),
      workouts: wos.length,
      workout_kcal: wos.reduce((a, w) => a + (w.calories ?? 0), 0),
      adjustment: adj?.total ?? 0,
      base_calories: adj?.base.calories ?? null,
      adjusted_calories: adj?.adjusted.calories ?? null,
    };
  });
  const known = (k: "active_kcal" | "steps") => series.filter((d) => d[k] !== null);
  const avg = (k: "active_kcal" | "steps") => (known(k).length ? Math.round(known(k).reduce((a, d) => a + (d[k] as number), 0) / known(k).length) : null);
  return ok({
    start,
    end,
    series,
    summary: {
      avgActive: avg("active_kcal"),
      avgSteps: avg("steps"),
      workouts: series.reduce((a, d) => a + d.workouts, 0),
      workoutDays: series.filter((d) => d.workouts > 0).length,
      daysAdjusted: series.filter((d) => d.adjustment > 0).length,
      avgAdjustment: series.filter((d) => d.adjustment > 0).length ? Math.round(series.reduce((a, d) => a + d.adjustment, 0) / series.filter((d) => d.adjustment > 0).length) : null,
    },
  });
});
