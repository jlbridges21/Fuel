import { z } from "zod";
import { check, handler, ok, parseJson, requireUser } from "@/lib/api";
import { resolveLogTime } from "@/lib/meals";
import { estimateExerciseCalories } from "@/lib/nutrition/exercise";
import { isoDateStr, timeStr } from "@/lib/validation";

export const GET = handler(async () => {
  const { supabase } = await requireUser();
  return ok({ exercise: check(await supabase.from("exercise_entries").select("*").order("logged_at", { ascending: false }).limit(200)) });
});

const schema = z.object({
  activity: z.enum(["walking", "running", "cycling", "strength", "swimming", "sports", "other"]),
  duration_min: z.number().positive().max(1440).nullable().optional(),
  distance_km: z.number().min(0).max(1000).nullable().optional(),
  calories: z.number().min(0).max(10000).nullable().optional(),
  local_date: isoDateStr,
  time: timeStr.optional(),
  note: z.string().max(500).nullable().optional(),
});

export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, schema);
  const t = resolveLogTime(profile, body.local_date, body.time);
  let calories = body.calories ?? null;
  let calories_source: "manual" | "estimate" = "manual";
  if (calories === null && body.duration_min) {
    const { data: w } = await supabase.from("weight_entries").select("weight_kg").order("measured_at", { ascending: false }).limit(1).maybeSingle();
    const { data: h } = await supabase.from("user_health_profiles").select("starting_weight_kg").maybeSingle();
    const kg = Number(w?.weight_kg ?? h?.starting_weight_kg ?? 0) || null;
    calories = estimateExerciseCalories(body.activity, body.duration_min, kg);
    calories_source = "estimate";
  }
  const exercise = check(
    await supabase
      .from("exercise_entries")
      .insert({ user_id: profile.id, activity: body.activity, duration_min: body.duration_min ?? null, distance_km: body.distance_km ?? null, calories, calories_source, logged_at: t.logged_at, local_date: t.local_date, note: body.note ?? null })
      .select("*")
      .single(),
  );
  return ok({ exercise });
});
