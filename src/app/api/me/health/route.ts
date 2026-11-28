import { z } from "zod";
import { check, handler, ok, parseJson, requireUser } from "@/lib/api";

const schema = z.object({
  birth_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  sex: z.enum(["male", "female"]).nullable().optional(),
  height_cm: z.number().min(50).max(260).nullable().optional(),
  starting_weight_kg: z.number().min(20).max(400).nullable().optional(),
  target_weight_kg: z.number().min(20).max(400).nullable().optional(),
  activity_level: z.enum(["sedentary", "light", "moderate", "very", "extreme"]).nullable().optional(),
  goal: z.enum(["lose", "maintain", "gain_muscle", "recomp", "performance", "custom"]).nullable().optional(),
  rate_kg_per_week: z.number().min(0).max(1).nullable().optional(),
  exercise_days_per_week: z.number().int().min(0).max(14).nullable().optional(),
  dietary_preferences: z.array(z.string().max(40)).max(10).optional(),
  protein_priority: z.enum(["standard", "high"]).optional(),
});

export const PUT = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, schema);
  if (body.birth_date && body.birth_date > new Date().toISOString().slice(0, 10)) {
    return Response.json({ error: "Birth date can't be in the future." }, { status: 400 });
  }
  const data = check(
    await supabase
      .from("user_health_profiles")
      .upsert({ user_id: profile.id, ...body }, { onConflict: "user_id" })
      .select("*")
      .single(),
  );
  return ok({ health: data });
});
