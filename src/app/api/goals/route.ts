import { z } from "zod";
import { check, handler, ok, parseJson, requireUser } from "@/lib/api";
import { applyGoalTargets, ensureGoalHistoryBaseline, recordGoalHistory } from "@/lib/goal-history";
import { goalProfileSettingsSchema, goalTargetsSchema } from "@/lib/nutrition/goal-snapshot";

const schema = goalTargetsSchema.extend({
  source: z.enum(["calculated", "manual", "recommendation"]).default("manual"),
  /** Apply to all past days instead of starting today. */
  retroactive: z.boolean().default(false),
  /** Goal, activity, target weight and adaptive toggle from the Goals & targets screen. */
  settings: goalProfileSettingsSchema.optional(),
});

export const GET = handler(async () => {
  const { supabase } = await requireUser();
  const goals = check(await supabase.from("nutrition_goals").select("*").order("effective_from"));
  return ok({ goals });
});

/**
 * Creates a new goal version effective today (history preserved). With
 * `retroactive`, all previous versions are replaced. Every save is also
 * recorded in goal_history so it can be restored later.
 */
export const POST = handler(async (req: Request) => {
  const ctx = await requireUser();
  const { retroactive, settings, ...body } = await parseJson(req, schema);
  await ensureGoalHistoryBaseline(ctx);
  const goal = await applyGoalTargets(ctx, body, { retroactive, settings });
  await recordGoalHistory(ctx, "saved");
  return ok({ goal });
});
