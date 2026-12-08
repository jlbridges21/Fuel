import { z } from "zod";
import { check, handler, HttpError, ok, parseJson, requireRunUser, uuid } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import { feedbackInput, splitInput } from "@/lib/run/results";
import { currentPlan, evaluatePlan, syncNutrition } from "@/lib/run/server";

type Ctx = { params: Promise<{ id: string }> };
async function idOf(ctx: Ctx) {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid id.");
  return id;
}

const patchSchema = z.object({
  feedback: feedbackInput.optional(),
  distance_km: z.number().min(0).max(400).nullable().optional(),
  moving_s: z.number().positive().max(400000).nullable().optional(),
  avg_hr: z.number().int().min(30).max(240).nullable().optional(),
  max_hr: z.number().int().min(30).max(240).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  completion: z.enum(["as_planned", "modified", "partial", "unplanned", "race"]).optional(),
  splits: z.array(splitInput).max(200).optional(),
});

/** Add/update feedback or correct a result (manual corrections are kept). */
export const PATCH = handler(async (req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { profile, supabase } = await requireRunUser();
  const b = await parseJson(req, patchSchema, 200_000);
  const cur = check(await supabase.from("workout_results").select("*").eq("id", id).maybeSingle());
  if (!cur) throw new HttpError(404, "not_found", "Result not found.");
  if (b.feedback) {
    const row = { user_id: profile.id, result_id: id, ...b.feedback, updated_at: new Date().toISOString() };
    check(await supabase.from("workout_feedback").upsert(row, { onConflict: "result_id" }));
  }
  const { feedback, splits, ...fields } = b;
  void feedback;
  if (Object.keys(fields).length) {
    const prov = { ...(cur.provenance ?? {}) } as Record<string, string>;
    for (const k of Object.keys(fields)) if (k !== "notes" && k !== "completion") prov[k] = "corrected";
    const upd: Record<string, unknown> = { ...fields, provenance: prov };
    const dist = fields.distance_km !== undefined ? fields.distance_km : cur.distance_km;
    const mov = fields.moving_s !== undefined ? fields.moving_s : cur.moving_s;
    if ((fields.distance_km !== undefined || fields.moving_s !== undefined) && dist && mov) upd.avg_pace_s_per_km = Math.round((Number(mov) / Number(dist)) * 100) / 100;
    check(await supabase.from("workout_results").update(upd).eq("id", id));
    if (fields.completion && cur.workout_id) await supabase.from("scheduled_workouts").update({ status: fields.completion === "partial" ? "partial" : "completed" }).eq("id", cur.workout_id);
  }
  if (splits) {
    check(await supabase.from("workout_splits").delete().eq("result_id", id));
    if (splits.length) check(await supabase.from("workout_splits").insert(splits.map((s, i) => ({ ...s, user_id: profile.id, result_id: id, position: i, source: "manual" }))));
  }
  const adjustments = await evaluatePlan(supabase, profile);
  return ok({ updated: true, adjustments });
});

/**
 * Delete a result. A manually created activity record goes with it; an imported
 * watch activity is never deleted (it stays in Fuel, just unlinked).
 */
export const DELETE = handler(async (_req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { profile, supabase } = await requireRunUser();
  const cur = check(await supabase.from("workout_results").select("id, workout_id, activity_id, local_date").eq("id", id).maybeSingle());
  if (!cur) throw new HttpError(404, "not_found", "Result not found.");
  check(await supabase.from("workout_results").delete().eq("id", id));
  if (cur.activity_id) {
    const { data: a } = await supabase.from("exercise_entries").select("id, source").eq("id", cur.activity_id).maybeSingle();
    if (a?.source === "manual") {
      const { data: planned } = cur.workout_id ? await supabase.from("scheduled_workouts").select("exercise_entry_id").eq("id", cur.workout_id).maybeSingle() : { data: null };
      if (planned?.exercise_entry_id === a.id) await supabase.from("exercise_entries").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", a.id);
      else await supabase.from("exercise_entries").delete().eq("id", a.id);
    }
  }
  if (cur.workout_id) await supabase.from("scheduled_workouts").update({ status: cur.local_date < todayIn(profile.timezone) ? "missed" : "scheduled" }).eq("id", cur.workout_id);
  const plan = await currentPlan(supabase);
  if (plan) await syncNutrition(supabase, profile, plan.id).catch(() => undefined);
  return ok({ deleted: true });
});
