import { z } from "zod";
import { check, handler, isoDate, ok, parseJson, parseQuery, requireRunUser } from "@/lib/api";
import { addDaysIso, todayIn } from "@/lib/dates";
import { resultInput, saveResult } from "@/lib/run/results";
import { evaluatePlan, syncNutrition, currentPlan } from "@/lib/run/server";

/** Recent results with feedback (bounded range). */
export const GET = handler(async (req: Request) => {
  const { profile, supabase } = await requireRunUser();
  const q = parseQuery(req.url, z.object({ from: isoDate.optional(), to: isoDate.optional() }));
  const today = todayIn(profile.timezone);
  const from = q.from ?? addDaysIso(today, -30);
  const to = q.to ?? today;
  return ok({ results: check(await supabase.from("workout_results").select("*, workout_feedback(*), scheduled_workouts(title, type)").gte("local_date", from).lte("local_date", to).order("local_date", { ascending: false }).limit(200)) });
});

/** Log a completed (planned or unplanned) workout; then evaluate the plan. */
export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireRunUser();
  const b = await parseJson(req, resultInput, 300_000);
  const saved = await saveResult(supabase, profile, b);
  if (saved.duplicate) return ok({ ...saved, adjustments: { applied: 0, proposed: 0 } });
  const adjustments = await evaluatePlan(supabase, profile);
  const plan = await currentPlan(supabase);
  if (plan) await syncNutrition(supabase, profile, plan.id).catch(() => undefined);
  return ok({ ...saved, adjustments });
});
