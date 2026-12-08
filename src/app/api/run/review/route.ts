import { z } from "zod";
import { RUN_WEEKLY_SYSTEM } from "@/lib/ai/prompts";
import { AiUnavailableError, loadSettings, runStructured } from "@/lib/ai/run";
import { runTextSchema } from "@/lib/ai/schemas";
import { check, handler, HttpError, isoDate, ok, parseJson, parseQuery, requireRunUser } from "@/lib/api";
import { addDaysIso, todayIn, weekStartOf } from "@/lib/dates";
import { sessionLoad } from "@/lib/run/analytics";
import { checkRunAiQuota, currentPlan, getRunner } from "@/lib/run/server";
import { formatDistance } from "@/lib/run/units";

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Deterministic weekly statistics (never AI-computed). */
async function weekStats(supabase: Awaited<ReturnType<typeof requireRunUser>>["supabase"], week: string, planId: string | null) {
  const end = addDaysIso(week, 6);
  const [ws, rs, adj, next] = await Promise.all([
    planId ? supabase.from("scheduled_workouts").select("id, kind, type, title, status, planned_distance_km").eq("plan_id", planId).gte("scheduled_date", week).lte("scheduled_date", end).neq("status", "cancelled") : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    supabase.from("workout_results").select("id, workout_id, activity_type, distance_km, moving_s, source, completion, workout_feedback(rpe, difficulty, fatigue, pain)").gte("local_date", week).lte("local_date", end),
    planId ? supabase.from("training_adjustments").select("title, classification, status").eq("plan_id", planId).gte("created_at", `${week}T00:00:00Z`).lte("created_at", `${end}T23:59:59Z`).in("status", ["applied", "proposed"]) : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    planId ? supabase.from("training_weeks").select("phase, focus, planned_km, is_cutback").eq("plan_id", planId).eq("start_date", addDaysIso(week, 7)).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const planned = (ws.data ?? []).filter((w) => w.kind === "run" || w.kind === "race");
  const runs = (rs.data ?? []).filter((r) => r.activity_type === "running");
  const fbs = (rs.data ?? []).map((r) => (Array.isArray(r.workout_feedback) ? r.workout_feedback[0] : r.workout_feedback) as { rpe: number | null; difficulty: number | null; fatigue: string | null; pain: string | null } | null).filter(Boolean) as Array<{ rpe: number | null; difficulty: number | null; fatigue: string | null; pain: string | null }>;
  const loads = (rs.data ?? []).map((r, i) => sessionLoad({ moving_s: n(r.moving_s), rpe: fbs[i]?.rpe ?? null })).filter((x): x is number => x !== null);
  return {
    week,
    plannedKm: Math.round(planned.reduce((s, w) => s + Number(w.planned_distance_km ?? 0), 0) * 10) / 10,
    completedKm: Math.round(runs.reduce((s, r) => s + Number(r.distance_km ?? 0), 0) * 10) / 10,
    plannedWorkouts: planned.length,
    completedWorkouts: planned.filter((w) => w.status === "completed" || w.status === "partial").length,
    skipped: planned.filter((w) => w.status === "skipped" || w.status === "missed").length,
    unplanned: runs.filter((r) => !r.workout_id).length,
    longestKm: Math.round(Math.max(0, ...runs.map((r) => Number(r.distance_km ?? 0))) * 10) / 10,
    avgRpe: fbs.filter((f) => f.rpe).length ? Math.round((fbs.reduce((s, f) => s + (f.rpe ?? 0), 0) / fbs.filter((f) => f.rpe).length) * 10) / 10 : null,
    harder: fbs.filter((f) => (f.difficulty ?? 0) >= 1).length,
    easier: fbs.filter((f) => (f.difficulty ?? 0) <= -1).length,
    fatigueFlags: fbs.filter((f) => f.fatigue === "unusual" || f.fatigue === "very").length,
    painFlags: fbs.filter((f) => f.pain === "affecting" || f.pain === "stopped").length,
    feedbackCount: fbs.length,
    sessionLoad: loads.length ? loads.reduce((s, x) => s + x, 0) : null,
    loadCoverage: runs.length ? loads.length / runs.length : 0,
    adjustments: (adj.data ?? []).map((a) => a.title as string),
    nextWeek: next.data ?? null,
    hasStravaData: runs.some((r) => r.source === "strava"),
  };
}

function fallbackNarrative(s: Awaited<ReturnType<typeof weekStats>>, units: "imperial" | "metric"): string {
  const parts: string[] = [];
  if (s.plannedWorkouts) parts.push(`You completed ${s.completedWorkouts} of ${s.plannedWorkouts} planned runs (${formatDistance(s.completedKm, units)} of ${formatDistance(s.plannedKm, units)}).`);
  else if (s.completedKm) parts.push(`You ran ${formatDistance(s.completedKm, units)} this week.`);
  else parts.push("No runs were logged this week.");
  if (s.longestKm) parts.push(`Longest run: ${formatDistance(s.longestKm, units)}.`);
  if (s.feedbackCount && s.harder > s.easier) parts.push(`${s.harder} run${s.harder === 1 ? "" : "s"} felt harder than expected — prioritise sleep and easy days.`);
  else if (s.feedbackCount && s.easier >= 2) parts.push("Several runs felt easier than expected.");
  if (s.painFlags) parts.push("You reported pain — if it persists, get it assessed.");
  if (s.nextWeek) parts.push(`Next week: ${(s.nextWeek as { focus?: string }).focus ?? "keep building consistently"}.`);
  return parts.join(" ");
}

/** Weekly review: cached per week; deterministic by default. */
export const GET = handler(async (req: Request) => {
  const { profile, supabase } = await requireRunUser();
  const q = parseQuery(req.url, z.object({ week: isoDate.optional() }));
  const today = todayIn(profile.timezone);
  const week = weekStartOf(q.week ?? addDaysIso(today, -7));
  const plan = await currentPlan(supabase);
  const { data: cached } = await supabase.from("weekly_training_reviews").select("*").eq("week_start", week).maybeSingle();
  const complete = addDaysIso(week, 6) < today;
  if (cached && complete) return ok({ review: cached, complete });
  const stats = await weekStats(supabase, week, plan?.id ?? null);
  const narrative = fallbackNarrative(stats, profile.units);
  if (!complete) return ok({ review: { week_start: week, stats, narrative, ai_generated: false }, complete });
  const review = check(await supabase.from("weekly_training_reviews").upsert({ user_id: profile.id, plan_id: plan?.id ?? null, week_start: week, stats, narrative, ai_generated: false }, { onConflict: "user_id,week_start" }).select("*").single());
  return ok({ review, complete });
});

/** One optional AI narrative per completed week (cached; never regenerated on load). */
export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireRunUser();
  const b = await parseJson(req, z.object({ week: isoDate }));
  const today = todayIn(profile.timezone);
  const week = weekStartOf(b.week);
  if (addDaysIso(week, 6) >= today) throw new HttpError(400, "incomplete", "Reviews are written once the week is complete.");
  const { data: cached } = await supabase.from("weekly_training_reviews").select("*").eq("week_start", week).maybeSingle();
  if (cached?.ai_generated) return ok({ review: cached });
  const plan = await currentPlan(supabase);
  const stats = cached?.stats ?? (await weekStats(supabase, week, plan?.id ?? null));
  if (!stats.plannedWorkouts && !stats.completedKm) throw new HttpError(400, "no_data", "There isn't enough data this week for a written review.");
  const runner = await getRunner(supabase);
  if (!runner?.ai_coaching) throw new HttpError(403, "ai_off", "AI coaching is turned off in your Fuel Run settings.");
  const settings = await loadSettings();
  await checkRunAiQuota(profile.id, settings.limits.runAiPerDay);
  try {
    // Strava-derived numbers are never sent to AI providers.
    const safe = stats.hasStravaData ? { ...stats, completedKm: null, longestKm: null, note: "Some distances come from a connected service and are omitted." } : stats;
    const { data } = await runStructured({ feature: "run_weekly", userId: profile.id, system: RUN_WEEKLY_SYSTEM, turns: [{ role: "user", content: `<DATA>\n${JSON.stringify({ units: profile.units, ...safe })}\n</DATA>\nWrite my weekly review.` }], schema: runTextSchema, schemaName: "weekly_review" });
    const review = check(await supabase.from("weekly_training_reviews").upsert({ user_id: profile.id, plan_id: plan?.id ?? null, week_start: week, stats, narrative: data.text, ai_generated: true }, { onConflict: "user_id,week_start" }).select("*").single());
    return ok({ review });
  } catch (e) {
    if (e instanceof AiUnavailableError) throw new HttpError(503, `ai_${e.reason}`, e.message);
    throw e;
  }
});
