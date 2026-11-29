import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Profile } from "../api";
import { addDaysIso, todayIn } from "../dates";
import { targetsForDate } from "../nutrition/goals";
import { normalizeGoals } from "../progress";
import { DISTANCES } from "./catalog";
import { currentIntensity } from "./context";
import { ZONE_LABEL } from "./performance";
import { predictFor, predictionContext } from "./predict-server";
import { ageOf, currentPlan, getRunner, loadWorkouts } from "./server";
import { formatDistance, formatDuration, formatPace, formatPaceRange } from "./units";
import { mainZone } from "./workout-model";

const NUTRITION_WORDS = /\b(eat|ate|food|fuel|fueling|fuelling|carb|carbs|protein|calorie|calories|meal|snack|breakfast|dinner|lunch|gel|hydrat|drink|nutrition|weight)\b/i;

/**
 * Narrow, deterministic context for the running coach. Only data relevant to
 * the question is included (nutrition only when asked about food/fueling).
 * Strava-derived activity is never sent to an AI provider.
 */
export async function buildRunCoachContext(supabase: SupabaseClient, profile: Profile, question: string): Promise<string> {
  const today = todayIn(profile.timezone);
  const u = profile.units;
  const [runner, plan, healthRes] = await Promise.all([getRunner(supabase), currentPlan(supabase), supabase.from("user_health_profiles").select("birth_date").maybeSingle()]);
  const age = ageOf(healthRes.data?.birth_date, today);
  const intensity = currentIntensity(runner, age);
  const [workouts, resultsRes, adjRes, racesRes] = await Promise.all([
    plan ? loadWorkouts(supabase, plan.id, addDaysIso(today, -7), addDaysIso(today, 10)) : Promise.resolve([]),
    supabase.from("workout_results").select("id, workout_id, local_date, activity_type, completion, distance_km, moving_s, avg_hr, source, workout_feedback(rpe, difficulty, fatigue, pain, energy)").gte("local_date", addDaysIso(today, -21)).order("local_date", { ascending: false }).limit(25),
    plan ? supabase.from("training_adjustments").select("title, reason, effect, classification, status, created_at").eq("plan_id", plan.id).order("created_at", { ascending: false }).limit(6) : Promise.resolve({ data: [] }),
    supabase.from("races").select("name, race_date, distance_km, priority, target_time_s, status").gte("race_date", today).order("race_date").limit(4),
  ]);
  const pctx = await predictionContext(supabase, runner, today);
  const titleOf = new Map(workouts.map((w) => [w.id, w.title]));
  const data: Record<string, unknown> = {
    today,
    units: u,
    runner: { ability: runner?.ability, experience: runner?.experience, avoid: runner?.health_notes?.avoid ?? [], prefers: runner?.preferences?.method ?? "pace" },
    plan: plan ? { title: plan.title, status: plan.status, goal: plan.goal_type, start: plan.start_date, end: plan.end_date, version: plan.current_version, phases: plan.summary?.phases } : "no active plan",
    fitness: pctx.index ? { index: pctx.index, confidence: pctx.confidence, note: runner?.fitness?.note } : "no benchmark — effort-based paces",
    pace_ranges: Object.fromEntries((["recovery", "easy", "long", "marathon", "half", "threshold", "interval"] as const).filter((z) => intensity.paces[z]).map((z) => [ZONE_LABEL[z], formatPaceRange(intensity.paces[z], u)])),
    hr_zones: intensity.hr ? { method: intensity.hr.label, estimated: intensity.hr.estimated, zones: intensity.hr.zones.map((z) => `Z${z.zone} ${z.low}-${z.high}`) } : "not configured",
    schedule: workouts.filter((w) => w.status !== "cancelled").map((w) => {
      const z = w.kind === "run" ? mainZone(w.structure, w.type) : null;
      const zones = "zones" in w.targets ? w.targets.zones : {};
      return { id: w.id, date: w.scheduled_date, title: w.title, status: w.status, suspended: w.suspended || undefined, distance: w.planned_distance_km ? formatDistance(w.planned_distance_km, u) : null, target: z && zones[z] ? `${ZONE_LABEL[z]} ${formatPaceRange(zones[z], u)}` : null };
    }),
    recent_results: (resultsRes.data ?? []).filter((r) => r.source !== "strava").map((r) => {
      const fb = (Array.isArray(r.workout_feedback) ? r.workout_feedback[0] : r.workout_feedback) as Record<string, unknown> | null;
      return { date: r.local_date, workout: r.workout_id ? titleOf.get(r.workout_id) ?? "planned workout" : "unplanned", type: r.activity_type, completion: r.completion, distance: r.distance_km ? formatDistance(Number(r.distance_km), u) : null, time: r.moving_s ? formatDuration(Number(r.moving_s)) : null, pace: r.distance_km && r.moving_s ? formatPace(Number(r.moving_s) / Number(r.distance_km), u) : null, avg_hr: r.avg_hr, feedback: fb };
    }),
    recent_adjustments: adjRes.data ?? [],
    upcoming_races: (racesRes.data ?? []).map((r) => ({ ...r, distance: formatDistance(Number(r.distance_km), u), target: r.target_time_s ? formatDuration(Number(r.target_time_s)) : null })),
    estimates: ["5k", "10k", "half", "marathon"].map((k) => {
      const d = DISTANCES.find((x) => x.key === k)!;
      const p = predictFor(pctx, d.km);
      return p && "time" in p ? `${d.label}: ${formatDuration(p.low)}–${formatDuration(p.high)} (${p.confidence} confidence)` : `${d.label}: not enough data`;
    }),
    note: "All numbers computed by Fuel Run. Activity from some connected services isn't shared with the coach.",
  };
  if (NUTRITION_WORDS.test(question)) {
    const [goals, food, w] = await Promise.all([
      supabase.from("nutrition_goals").select("*").order("effective_from"),
      supabase.from("food_entry_totals").select("calories, protein_g, carbs_g, fat_g").eq("local_date", today),
      supabase.from("weight_entries").select("weight_kg").eq("excluded", false).order("measured_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    const t = targetsForDate(normalizeGoals(goals.data ?? []), today);
    const eaten = (food.data ?? []).reduce((a, x) => ({ cal: a.cal + Number(x.calories ?? 0), p: a.p + Number(x.protein_g ?? 0), c: a.c + Number(x.carbs_g ?? 0), f: a.f + Number(x.fat_g ?? 0) }), { cal: 0, p: 0, c: 0, f: 0 });
    data.nutrition_today = { base_targets: t ? { calories: t.calories, protein_g: t.protein_g, carbs_g: t.carbs_g, fat_g: t.fat_g } : "not set", eaten: { calories: Math.round(eaten.cal), protein_g: Math.round(eaten.p), carbs_g: Math.round(eaten.c), fat_g: Math.round(eaten.f) }, note: "From Fuel. Activity adjustments may raise today's goal; see the Fuel app." };
    if (w.data) data.latest_weight = u === "imperial" ? `${Math.round(Number(w.data.weight_kg) * 2.20462)} lb` : `${Math.round(Number(w.data.weight_kg))} kg`;
  }
  return JSON.stringify(data);
}

/** For the Fuel nutrition coach: the next few days of planned training (narrow). */
export async function runContextForNutritionCoach(supabase: SupabaseClient, profile: Profile): Promise<Record<string, unknown> | null> {
  const plan = await currentPlan(supabase);
  if (!plan) return null;
  const today = todayIn(profile.timezone);
  const ws = await loadWorkouts(supabase, plan.id, today, addDaysIso(today, 2));
  return { fuel_run_plan: plan.title, next_workouts: ws.filter((w) => w.status === "scheduled" && (w.kind === "run" || w.kind === "race" || w.kind === "strength")).map((w) => ({ date: w.scheduled_date, title: w.title, distance: w.planned_distance_km ? formatDistance(w.planned_distance_km, profile.units) : null, minutes: w.planned_duration_min ? Math.round(w.planned_duration_min) : null })) };
}
