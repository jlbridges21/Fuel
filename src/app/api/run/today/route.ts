import { differenceInCalendarDays, parseISO } from "date-fns";
import { handler, logAppError, ok, requireRunUser } from "@/lib/api";
import { addDaysIso, todayIn, weekStartOf } from "@/lib/dates";
import { targetsForDate } from "@/lib/nutrition/goals";
import { normalizeGoals } from "@/lib/progress";
import { distanceLabel } from "@/lib/run/catalog";
import { evaluatePlan, currentPlan, getRunner, loadWorkouts, syncImports, syncNutrition, type MatchSuggestion } from "@/lib/run/server";

export const maxDuration = 30;

/**
 * The Today dashboard. Bounded queries only (this week ± a few days); runs the
 * deterministic evaluation and activity matching first so the view is current.
 * No AI is called here.
 */
export const GET = handler(async () => {
  const { profile, supabase } = await requireRunUser();
  const runner = await getRunner(supabase);
  if (!runner || runner.onboarding_status !== "completed") return ok({ onboarding: runner?.onboarding_status ?? "not_started", plan: null });
  const today = todayIn(profile.timezone);
  let plan = await currentPlan(supabase);

  let suggestions: MatchSuggestion[] = [];
  if (plan) {
    try {
      suggestions = await syncImports(supabase, profile, plan.id);
      await evaluatePlan(supabase, profile);
      await syncNutrition(supabase, profile, plan.id);
    } catch (e) {
      await logAppError("app", "Fuel Run today sync failed", { userId: profile.id, detail: { msg: String((e as Error)?.message ?? e).slice(0, 120) } });
    }
    plan = await currentPlan(supabase);
  }

  const weekStart = weekStartOf(today);
  const [workouts, race, proposals, recentAdj, pause, resultsRes, goalsRes, foodRes] = await Promise.all([
    plan ? loadWorkouts(supabase, plan.id, weekStart, addDaysIso(today, 10)) : Promise.resolve([]),
    plan?.race_id ? supabase.from("races").select("*").eq("id", plan.race_id).maybeSingle().then((r) => r.data) : Promise.resolve(null),
    plan ? supabase.from("training_adjustments").select("*").eq("plan_id", plan.id).eq("status", "proposed").order("created_at", { ascending: false }).limit(5).then((r) => r.data ?? []) : Promise.resolve([]),
    plan ? supabase.from("training_adjustments").select("id, title, reason, effect, classification, status, created_at, rule").eq("plan_id", plan.id).eq("status", "applied").neq("rule", "undo").gte("created_at", new Date(Date.now() - 3 * 86_400_000).toISOString()).order("created_at", { ascending: false }).limit(5).then((r) => r.data ?? []) : Promise.resolve([]),
    supabase.from("training_pauses").select("*").eq("status", "active").maybeSingle().then((r) => r.data),
    supabase.from("workout_results").select("id, workout_id, local_date, activity_type, completion, distance_km, moving_s, avg_pace_s_per_km, source, workout_feedback(id)").gte("local_date", addDaysIso(today, -7)).order("local_date", { ascending: false }),
    supabase.from("nutrition_goals").select("*").order("effective_from"),
    supabase.from("food_entry_totals").select("calories, protein_g, carbs_g").eq("local_date", today),
  ]);

  const results = resultsRes.data ?? [];
  const byWorkout = new Map(results.filter((r) => r.workout_id).map((r) => [r.workout_id as string, r]));
  const week = workouts.filter((w) => w.scheduled_date <= addDaysIso(weekStart, 6));
  const weekRuns = week.filter((w) => (w.kind === "run" || w.kind === "race") && w.status !== "cancelled");
  const weekResults = results.filter((r) => r.activity_type === "running" && r.local_date >= weekStart && r.local_date <= addDaysIso(weekStart, 6));
  const completedKm = weekResults.reduce((s, r) => s + Number(r.distance_km ?? 0), 0);

  const weekNo = plan ? Math.floor(differenceInCalendarDays(parseISO(weekStart), parseISO(weekStartOf(plan.start_date))) / 7) + 1 : null;
  const { data: weekRow } = plan ? await supabase.from("training_weeks").select("week_number, phase, focus, is_cutback, planned_km").eq("plan_id", plan.id).eq("start_date", weekStart).maybeSingle() : { data: null };
  const totalWeeks = plan ? Math.floor(differenceInCalendarDays(parseISO(weekStartOf(plan.end_date)), parseISO(weekStartOf(plan.start_date))) / 7) + 1 : null;

  // Nutrition (compact, read-only)
  const targets = targetsForDate(normalizeGoals(goalsRes.data ?? []), today);
  const eaten = (foodRes.data ?? []).reduce((a, x) => ({ calories: a.calories + Number(x.calories ?? 0), protein_g: a.protein_g + Number(x.protein_g ?? 0), carbs_g: a.carbs_g + Number(x.carbs_g ?? 0) }), { calories: 0, protein_g: 0, carbs_g: 0 });

  // Deterministic insights (only when supported by data)
  const insights: string[] = [];
  if (weekRow?.is_cutback) insights.push("This is a recovery week — lighter on purpose so your body absorbs recent training.");
  const longThisWeek = week.find((w) => w.type.startsWith("long") && w.status === "scheduled" && w.scheduled_date >= today);
  if (longThisWeek && longThisWeek.scheduled_date !== today) insights.push(`Your long run is on ${new Date(longThisWeek.scheduled_date + "T12:00:00").toLocaleDateString("en-US", { weekday: "long" })}.`);
  const easyFeedback = await supabase.from("workout_feedback").select("difficulty, created_at").gte("created_at", new Date(Date.now() - 14 * 86_400_000).toISOString());
  const fb = easyFeedback.data ?? [];
  if (fb.length >= 4 && fb.filter((f) => (f.difficulty ?? 0) <= -1).length >= Math.ceil(fb.length * 0.6)) insights.push("Most of your recent runs felt easier than expected.");
  if (recentAdj.length) insights.push("Your training plan was updated recently — see the details below.");

  const needsFeedback = results.filter((r) => r.activity_type === "running" && !(Array.isArray(r.workout_feedback) ? r.workout_feedback.length : r.workout_feedback)).slice(0, 3);

  return ok({
    onboarding: "completed",
    today,
    plan: plan ? { id: plan.id, title: plan.title, status: plan.status, goal_type: plan.goal_type, start_date: plan.start_date, end_date: plan.end_date, version: plan.current_version, week: weekRow?.week_number ?? weekNo, totalWeeks, phase: weekRow?.phase ?? null, focus: weekRow?.focus ?? null, cutback: weekRow?.is_cutback ?? false } : null,
    race: race ? { ...race, label: distanceLabel(Number(race.distance_km), race.distance_key), daysUntil: differenceInCalendarDays(parseISO(race.race_date), parseISO(today)) } : null,
    todayWorkouts: workouts.filter((w) => w.scheduled_date === today && w.status !== "cancelled").map((w) => ({ ...w, result: byWorkout.get(w.id) ?? null })),
    week: {
      start: weekStart,
      plannedKm: Math.round(weekRuns.reduce((s, w) => s + (w.planned_distance_km ?? 0), 0) * 10) / 10,
      completedKm: Math.round(completedKm * 10) / 10,
      plannedRuns: weekRuns.length,
      // Runs actually done this week (including unplanned runs and runs from a previous plan version).
      completedRuns: Math.max(weekRuns.filter((w) => w.status === "completed" || w.status === "partial").length, weekResults.length),
      days: week.filter((w) => w.status !== "cancelled").map((w) => ({ id: w.id, date: w.scheduled_date, kind: w.kind, type: w.type, status: w.status, suspended: w.suspended })),
    },
    upcoming: workouts.filter((w) => w.scheduled_date > today && w.status === "scheduled").slice(0, 6),
    proposals,
    recentAdjustments: recentAdj,
    pause,
    suggestions,
    needsFeedback,
    todayResults: results.filter((r) => r.local_date === today && !(r.workout_id && workouts.some((w) => w.id === r.workout_id))),
    insights,
    nutrition: targets ? { target: targets.calories, eaten: Math.round(eaten.calories), protein: Math.round(eaten.protein_g), proteinTarget: targets.protein_g, carbs: Math.round(eaten.carbs_g), carbsTarget: targets.carbs_g } : null,
    preferences: runner.preferences,
  });
});
