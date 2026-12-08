import { z } from "zod";
import { check, handler, HttpError, parseQuery, requireRunUser } from "@/lib/api";
import { serverEnv } from "@/lib/env";
import { plansIcs, workoutsCsv, type ExportResult, type ExportWorkout } from "@/lib/run/export";
import { currentPlan, loadWorkouts } from "@/lib/run/server";

/** Download the current plan (CSV with actual results, or a static ICS calendar). */
export const GET = handler(async (req: Request) => {
  const { profile, supabase } = await requireRunUser();
  const q = parseQuery(req.url, z.object({ format: z.enum(["csv", "ics"]), plan: z.string().uuid().optional() }));
  const plan = q.plan ? check(await supabase.from("training_plans").select("*").eq("id", q.plan).maybeSingle()) : await currentPlan(supabase);
  if (!plan) throw new HttpError(404, "no_plan", "No plan to export.");
  const workouts = (await loadWorkouts(supabase, (plan as { id: string }).id)) as unknown as ExportWorkout[];
  const stamp = new Date().toISOString().slice(0, 10);
  if (q.format === "ics") {
    const body = plansIcs(workouts, profile.units, { calName: `Fuel Run · ${(plan as { title: string }).title}`, appUrl: serverEnv.appUrl });
    return new Response(body, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="fuel-run-plan-${stamp}.ics"`, "Cache-Control": "no-store" } });
  }
  const { data: res } = await supabase.from("workout_results").select("workout_id, local_date, activity_type, completion, distance_km, moving_s, avg_pace_s_per_km, avg_hr, max_hr, source, workout_feedback(rpe, difficulty, fatigue, pain)").gte("local_date", (plan as { start_date: string }).start_date).lte("local_date", (plan as { end_date: string }).end_date);
  const results: ExportResult[] = (res ?? []).map((r) => {
    const fb = (Array.isArray(r.workout_feedback) ? r.workout_feedback[0] : r.workout_feedback) as { rpe: number | null; difficulty: number | null; fatigue: string | null; pain: string | null } | null;
    return { workout_id: r.workout_id, local_date: r.local_date, activity_type: r.activity_type, completion: r.completion, distance_km: r.distance_km === null ? null : Number(r.distance_km), moving_s: r.moving_s === null ? null : Number(r.moving_s), avg_pace_s_per_km: r.avg_pace_s_per_km === null ? null : Number(r.avg_pace_s_per_km), avg_hr: r.avg_hr, max_hr: r.max_hr, source: r.source, rpe: fb?.rpe ?? null, difficulty: fb?.difficulty ?? null, fatigue: fb?.fatigue ?? null, pain: fb?.pain ?? null };
  });
  return new Response(workoutsCsv(workouts, results, profile.units), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="fuel-run-training-${stamp}.csv"`, "Cache-Control": "no-store" } });
});
