import { check, handler, HttpError, ok, requireUser, uuid } from "@/lib/api";
import { applyGoalTargets, ensureGoalHistoryBaseline, recordGoalHistory } from "@/lib/goal-history";
import { goalSnapshotSchema } from "@/lib/nutrition/goal-snapshot";

/** Restore a previous version of the user's targets (effective from today). */
export const POST = handler(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid id.");
  const auth = await requireUser();
  const row = check(await auth.supabase.from("goal_history").select("snapshot").eq("id", id).eq("user_id", auth.profile.id).maybeSingle()) as { snapshot: unknown } | null;
  if (!row) throw new HttpError(404, "not_found", "That version is no longer in your history.");
  const parsed = goalSnapshotSchema.safeParse(row.snapshot);
  if (!parsed.success) throw new HttpError(400, "invalid", "That version can't be restored.");
  const { goal, activity_level, target_weight_kg, adaptive_recommendations, ...targets } = parsed.data;
  await ensureGoalHistoryBaseline(auth);
  const saved = await applyGoalTargets(auth, { ...targets, source: "manual" }, {
    settings: { goal, activity_level, target_weight_kg: target_weight_kg && target_weight_kg >= 20 && target_weight_kg <= 400 ? target_weight_kg : null, adaptive_recommendations },
  });
  await recordGoalHistory(auth, "restored");
  return ok({ goal: saved });
});
