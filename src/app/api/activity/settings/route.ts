import { z } from "zod";
import { check, handler, ok, parseJson, requireUser } from "@/lib/api";
import { todayIn } from "@/lib/dates";

const schema = z.object({
  primary_source: z.enum(["manual", "apple_health", "garmin", "strava"]),
  mode: z.enum(["fixed", "wearable", "manual", "override"]),
  eat_back_pct: z.number().min(0).max(100),
  baseline_kcal: z.number().min(0).max(3000),
  workout_allowance_kcal: z.number().min(0).max(3000),
  base_includes: z.enum(["excludes_workouts", "includes_routine", "unknown"]),
  planned_adjust: z.boolean(),
  max_adjust_kcal: z.number().min(0).max(5000).nullable(),
  macro_mode: z.enum(["calories", "carbs", "carbs_fats", "custom"]),
  protein_pct: z.number().min(0).max(100).default(0),
  carb_pct: z.number().min(0).max(100),
  fat_pct: z.number().min(0).max(100),
});

export const GET = handler(async () => {
  const { supabase } = await requireUser();
  return ok({ settings: check(await supabase.from("activity_settings").select("*").order("effective_from")) ?? [] });
});

/** New settings version effective today; past days keep the settings that applied then. */
export const PUT = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, schema);
  if (body.protein_pct + body.carb_pct + body.fat_pct > 100.5) return Response.json({ error: "Protein, carb and fat shares can't add up to more than 100%." }, { status: 400 });
  const row = check(
    await supabase.from("activity_settings").upsert({ ...body, user_id: profile.id, effective_from: todayIn(profile.timezone) }, { onConflict: "user_id,effective_from" }).select("*").single(),
  );
  return ok({ setting: row });
});
