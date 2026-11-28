import { z } from "zod";
import { check, handler, HttpError, ok, parseJson, requireUser, uuid } from "@/lib/api";
import { estimateWorkout, type Activity } from "@/lib/activity/exercise";
import { reconcileDates } from "@/lib/activity/reconcile-server";
import { bodyWeightForEstimates } from "@/lib/activity/server";

type Ctx = { params: Promise<{ id: string }> };
async function idOf(ctx: Ctx) {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid id.");
  return id;
}

const patchSchema = z.object({
  status: z.enum(["planned", "completed", "cancelled"]).optional(),
  duration_min: z.number().positive().max(1440).nullable().optional(),
  distance_km: z.number().min(0).max(1000).nullable().optional(),
  intensity: z.enum(["light", "moderate", "vigorous"]).nullable().optional(),
  /** Explicit calories (wearable/gym). null = recalculate the estimate. */
  calories: z.number().min(0).max(10000).nullable().optional(),
  note: z.string().max(500).nullable().optional(),
  /** Calories this workout should count for (any source). null = clear the override. */
  override_kcal: z.number().min(0).max(5000).nullable().optional(),
  /** Leave the workout out of goals and analytics (imported workouts stay excluded on future syncs). */
  excluded: z.boolean().optional(),
});

/** Complete, edit, cancel or re-estimate a workout. Completing replaces the planned estimate (never adds to it). */
export const PATCH = handler(async (req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { supabase } = await requireUser();
  const b = await parseJson(req, patchSchema);
  const cur = check(await supabase.from("exercise_entries").select("*").eq("id", id).maybeSingle());
  if (!cur) throw new HttpError(404, "not_found", "Workout not found.");
  if (cur.source !== "manual" && (b.duration_min !== undefined || b.distance_km !== undefined || b.calories !== undefined)) throw new HttpError(400, "imported", "Imported workouts can't be edited here.");
  const next = { ...cur, ...b };
  const update: Record<string, unknown> = { ...b, updated_at: new Date().toISOString() };
  if (b.status === "completed" && cur.status !== "completed") update.completed_at = new Date().toISOString();
  const inputsChanged = b.duration_min !== undefined || b.distance_km !== undefined || b.intensity !== undefined;
  if (b.calories !== undefined && b.calories !== null) update.calories_source = "manual";
  else if (b.calories === null || (inputsChanged && cur.calories_source === "estimate")) {
    const bw = await bodyWeightForEstimates(supabase);
    const est = estimateWorkout({ activity: next.activity as Activity, weightKg: bw.kg, durationMin: next.duration_min === null ? null : Number(next.duration_min), distanceKm: next.distance_km === null ? null : Number(next.distance_km), intensity: next.intensity });
    update.calories = est?.kcal ?? null;
    update.calories_source = "estimate";
    update.estimate = est ? { ...est, bodyWeightSource: bw.source, bodyWeightDate: bw.date } : null;
  }
  const exercise = check(await supabase.from("exercise_entries").update(update).eq("id", id).select("*").single());
  if (b.status === "completed" || b.excluded === false || inputsChanged) await reconcileDates(supabase, exercise.user_id, [exercise.local_date]);
  return ok({ exercise });
});

/** Manual workouts are deleted. Imported ones are excluded instead, so the next sync doesn't bring them back. */
export const DELETE = handler(async (_req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { supabase } = await requireUser();
  const cur = check(await supabase.from("exercise_entries").select("id, source").eq("id", id).maybeSingle());
  if (!cur) throw new HttpError(404, "not_found", "Workout not found.");
  if (cur.source !== "manual") {
    check(await supabase.from("exercise_entries").update({ excluded: true, updated_at: new Date().toISOString() }).eq("id", id));
    return ok({ deleted: false, excluded: true });
  }
  check(await supabase.from("exercise_entries").delete().eq("id", id));
  return ok({ deleted: true });
});
