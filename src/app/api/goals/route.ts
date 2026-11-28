import { z } from "zod";
import { check, handler, ok, parseJson, requireUser } from "@/lib/api";
import { todayIn } from "@/lib/dates";

const override = z
  .object({
    calories: z.number().min(0).max(10000).optional(),
    protein_g: z.number().min(0).max(1000).optional(),
    carbs_g: z.number().min(0).max(2000).optional(),
    fat_g: z.number().min(0).max(1000).optional(),
  })
  .strict();

const schema = z.object({
  calories: z.number().min(500).max(10000),
  protein_g: z.number().min(0).max(1000),
  carbs_g: z.number().min(0).max(2000),
  fat_g: z.number().min(0).max(1000),
  fiber_g: z.number().min(0).max(200).nullable(),
  water_ml: z.number().min(0).max(15000).nullable(),
  sugar_max_g: z.number().min(0).max(1000).nullable().optional(),
  sat_fat_max_g: z.number().min(0).max(500).nullable().optional(),
  sodium_max_mg: z.number().min(0).max(20000).nullable().optional(),
  cholesterol_max_mg: z.number().min(0).max(5000).nullable().optional(),
  macro_mode: z.enum(["auto", "grams", "percent"]).default("grams"),
  day_overrides: z.partialRecord(z.enum(["0", "1", "2", "3", "4", "5", "6"]), override).default({}),
  weekly_budget_enabled: z.boolean().default(false),
  exercise_adjust_enabled: z.boolean().default(false),
  source: z.enum(["calculated", "manual", "recommendation"]).default("manual"),
  /** Apply to all past days instead of starting today. */
  retroactive: z.boolean().default(false),
});

export const GET = handler(async () => {
  const { supabase } = await requireUser();
  const goals = check(await supabase.from("nutrition_goals").select("*").order("effective_from"));
  return ok({ goals });
});

/**
 * Creates a new goal version effective today (history preserved). With
 * `retroactive`, all previous versions are replaced.
 */
export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const { retroactive, ...body } = await parseJson(req, schema);
  const today = todayIn(profile.timezone);
  if (retroactive) {
    check(await supabase.from("nutrition_goals").delete().eq("user_id", profile.id));
  }
  const effective_from = retroactive ? "2000-01-01" : today;
  const goal = check(
    await supabase
      .from("nutrition_goals")
      .upsert({ user_id: profile.id, effective_from, ...body }, { onConflict: "user_id,effective_from" })
      .select("*")
      .single(),
  );
  return ok({ goal });
});
