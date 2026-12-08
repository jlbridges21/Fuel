import { z } from "zod";
import { check, handler, HttpError, ok, parseJson, requireUser, uuid } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import { ensureGoalHistoryBaseline, recordGoalHistory } from "@/lib/goal-history";
import { rescaleMacros } from "@/lib/nutrition/targets";

/** Accept or dismiss an adaptive recommendation. Targets never change without this explicit action. */
export const POST = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid id.");
  const auth = await requireUser();
  const { profile, supabase } = auth;
  const { action } = await parseJson(req, z.object({ action: z.enum(["accept", "dismiss"]) }));
  const rec = check(await supabase.from("nutrition_recommendations").select("*").eq("id", id).eq("status", "pending").maybeSingle());
  if (!rec) throw new HttpError(404, "not_found", "Recommendation not found.");

  if (action === "accept") {
    const goals = check(await supabase.from("nutrition_goals").select("*").order("effective_from", { ascending: false }).limit(1)) ?? [];
    const g = goals[0];
    if (!g) throw new HttpError(400, "no_goal", "Set up your goals first.");
    const newCal = Number(rec.proposed_value);
    const macros = rescaleMacros(Number(g.calories), newCal, Number(g.protein_g), Number(g.carbs_g), Number(g.fat_g));
    // Keep protein steady; adjust carbs/fat.
    const protein = Number(g.protein_g);
    const remaining = newCal - protein * 4;
    const fat = Math.round(Math.max(macros.fat_g, 0));
    const carbs = Math.max(0, Math.round((remaining - fat * 9) / 4));
    const { id: _id, user_id: _u, created_at: _c, effective_from: _e, ...rest } = g;
    void _id; void _u; void _c; void _e;
    await ensureGoalHistoryBaseline(auth);
    check(
      await supabase
        .from("nutrition_goals")
        .upsert({ ...rest, user_id: profile.id, effective_from: todayIn(profile.timezone), calories: newCal, protein_g: protein, carbs_g: carbs, fat_g: fat, source: "recommendation" }, { onConflict: "user_id,effective_from" }),
    );
    await recordGoalHistory(auth, "recommendation");
  }
  check(await supabase.from("nutrition_recommendations").update({ status: action === "accept" ? "accepted" : "dismissed", resolved_at: new Date().toISOString() }).eq("id", id));
  return ok({ status: action });
});
