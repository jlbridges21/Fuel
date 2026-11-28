import { z } from "zod";
import { check, handler, ok, parseJson, parseQuery, requireUser } from "@/lib/api";
import { ACTIVITIES, estimateWorkout } from "@/lib/activity/exercise";
import { reconcileDates } from "@/lib/activity/reconcile-server";
import { bodyWeightForEstimates } from "@/lib/activity/server";
import { resolveLogTime } from "@/lib/meals";
import { isoDateStr, timeStr } from "@/lib/validation";

export const GET = handler(async (req: Request) => {
  const { supabase } = await requireUser();
  const q = parseQuery(req.url, z.object({ from: isoDateStr.optional(), to: isoDateStr.optional() }));
  let query = supabase.from("exercise_entries").select("*").order("logged_at", { ascending: false }).limit(300);
  if (q.from) query = query.gte("local_date", q.from);
  if (q.to) query = query.lte("local_date", q.to);
  const bw = await bodyWeightForEstimates(supabase);
  return ok({ exercise: check(await query), bodyWeight: bw });
});

const workoutSchema = z.object({
  activity: z.enum(ACTIVITIES),
  status: z.enum(["planned", "completed"]).default("completed"),
  duration_min: z.number().positive().max(1440).nullable().optional(),
  distance_km: z.number().min(0).max(1000).nullable().optional(),
  intensity: z.enum(["light", "moderate", "vigorous"]).nullable().optional(),
  calories: z.number().min(0).max(10000).nullable().optional(),
  local_date: isoDateStr,
  time: timeStr.optional(),
  note: z.string().max(500).nullable().optional(),
  template_id: z.string().uuid().nullable().optional(),
});

/** Plan or log a workout. Calories are a deterministic net estimate unless the user overrides them. */
export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const b = await parseJson(req, workoutSchema);
  const t = resolveLogTime(profile, b.local_date, b.time);
  const bw = await bodyWeightForEstimates(supabase);
  const est = estimateWorkout({ activity: b.activity, weightKg: bw.kg, durationMin: b.duration_min, distanceKm: b.distance_km, intensity: b.intensity });
  const manual = b.calories !== null && b.calories !== undefined;
  const row = {
    user_id: profile.id,
    activity: b.activity,
    status: b.status,
    duration_min: b.duration_min ?? null,
    distance_km: b.distance_km ?? null,
    intensity: b.intensity ?? null,
    calories: manual ? b.calories : est?.kcal ?? null,
    calories_source: manual ? "manual" : "estimate",
    estimate: est ? { ...est, bodyWeightSource: bw.source, bodyWeightDate: bw.date } : null,
    logged_at: t.logged_at,
    local_date: t.local_date,
    note: b.note ?? null,
    template_id: b.template_id ?? null,
    completed_at: b.status === "completed" ? t.logged_at : null,
  };
  const exercise = check(await supabase.from("exercise_entries").insert(row).select("*").single());
  // Logged after the watch already synced the same session? Count it once.
  const duplicates = await reconcileDates(supabase, profile.id, [exercise.local_date]);
  return ok({ exercise, estimate: est, bodyWeight: bw, duplicates });
});
