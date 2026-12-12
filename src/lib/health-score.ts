/**
 * Point & Eat Health Score — a deterministic behavioral goal-alignment score (0–100).
 * It reflects how logged behavior lines up with the user's OWN targets.
 * It is not a medical or clinical assessment.
 *
 * Missing data is "not assessed" (excluded, weights renormalized), never zero.
 */

import { bandedCalorieRatio, bandFor } from "./nutrition/achievement";

export const SCORE_VERSION = "hs-2";

export const SCORE_WEIGHTS = {
  calories: 25,
  protein: 20,
  macros: 15,
  fiber: 10,
  hydration: 10,
  activity: 10,
  weight: 10,
} as const;
export type ComponentKey = keyof typeof SCORE_WEIGHTS;

export const COMPONENT_LABEL: Record<ComponentKey, string> = {
  calories: "Calories",
  protein: "Protein",
  macros: "Carbs & fat balance",
  fiber: "Fiber & limits",
  hydration: "Hydration",
  activity: "Activity plan",
  weight: "Weight trend",
};

/** Minimum share of total weight that must be assessed to show an overall score. */
export const MIN_COVERAGE = 0.45;

export interface DayInput {
  date: string;
  /** User objective; makes calorie alignment goal-aware (shared with the calendar achievement). */
  goal?: string | null;
  status: "in_progress" | "complete" | "not_logged";
  totals: { calories: number | null; protein_g: number | null; carbs_g: number | null; fat_g: number | null; fiber_g: number | null; sat_fat_g: number | null; sodium_mg: number | null; fiberKnown: boolean };
  targets: { calories: number; protein_g: number; carbs_g: number; fat_g: number; fiber_g: number | null; water_ml: number | null; sat_fat_max_g: number | null; sodium_max_mg: number | null } | null;
  water_ml: number;
  tracksWater: boolean;
  plan: "rest" | "workout" | "unsure" | null;
  workoutsPlanned: number;
  workoutsCompleted: number;
  weight: WeightAssessment;
  /** The day's Strava activity bonus has expired; over-target calories can't be judged. */
  activityExpired?: boolean;
}

export interface WeightAssessment {
  score: number | null;
  text: string;
}

export interface ComponentResult {
  key: ComponentKey;
  score: number | null; // null = not assessed
  status: "assessed" | "not_assessed" | "pending";
  text: string;
}

export interface DayScore {
  date: string;
  overall: number | null;
  coverage: number;
  provisional: boolean;
  status: DayInput["status"];
  components: ComponentResult[];
  version: string;
}

/** Smooth piecewise score for |actual/target − 1|. */
export function closeness(ratio: number, tolerance = 1): number {
  const dev = Math.abs(ratio - 1) / tolerance;
  const pts: Array<[number, number]> = [
    [0, 100],
    [0.05, 100],
    [0.1, 90],
    [0.2, 70],
    [0.35, 40],
    [0.5, 15],
    [1, 0],
  ];
  for (let i = 1; i < pts.length; i++) {
    if (dev <= pts[i][0]) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      return Math.round(y0 + ((dev - x0) / (x1 - x0)) * (y1 - y0));
    }
  }
  return 0;
}

/** "Reach at least X" targets (protein, fiber, water): capped at 100, no reward for excess. */
export function reachScore(ratio: number, excessPenaltyFrom = 2): number {
  if (ratio >= excessPenaltyFrom) return 90;
  if (ratio >= 0.9) return 100;
  return Math.max(0, Math.round((ratio / 0.9) * 100));
}

function limitScore(value: number, limit: number): number {
  return value <= limit ? 100 : closeness(value / limit);
}

const na = (key: ComponentKey, text: string): ComponentResult => ({ key, score: null, status: "not_assessed", text });
const pending = (key: ComponentKey, text: string): ComponentResult => ({ key, score: null, status: "pending", text });
const ok = (key: ComponentKey, score: number, text: string): ComponentResult => ({ key, score, status: "assessed", text });

export function scoreDay(d: DayInput): DayScore {
  const t = d.targets;
  const inProgress = d.status === "in_progress";
  const comps: ComponentResult[] = [];

  if (d.status === "not_logged" || !t) {
    return { date: d.date, overall: null, coverage: 0, provisional: false, status: d.status, components: (Object.keys(SCORE_WEIGHTS) as ComponentKey[]).map((k) => na(k, t ? "No food logged." : "No targets set.")), version: SCORE_VERSION };
  }

  // Calories
  const cal = d.totals.calories ?? 0;
  const calRatio = t.calories > 0 ? cal / t.calories : 0;
  const expiredOver = Boolean(d.activityExpired) && calRatio > bandFor(d.goal).high;
  if (expiredOver) comps.push(na("calories", "This day's Strava activity is no longer stored, so calories aren't scored."));
  else if (inProgress && calRatio <= 1.05) comps.push(pending("calories", `${Math.round(cal).toLocaleString("en-US")} of ${Math.round(t.calories).toLocaleString("en-US")} kcal so far.`));
  else comps.push(ok("calories", closeness(d.goal !== undefined ? bandedCalorieRatio(calRatio, d.goal) : calRatio), calRatio > 1.05 ? `About ${Math.round((calRatio - 1) * 100)}% above your target.` : calRatio < 0.95 ? `About ${Math.round((1 - calRatio) * 100)}% below your target.` : "Close to your calorie target."));

  // Protein
  if (!t.protein_g) comps.push(na("protein", "No protein target."));
  else {
    const p = d.totals.protein_g ?? 0;
    const r = p / t.protein_g;
    if (inProgress && r < 0.9) comps.push(pending("protein", `${Math.round(t.protein_g - p)}g of protein to go.`));
    else comps.push(ok("protein", reachScore(r), r >= 0.9 ? "You reached your protein target." : `${Math.round(p)}g of ${Math.round(t.protein_g)}g.`));
  }

  // Carbs & fat (wider tolerance — normal day-to-day variation)
  if (expiredOver) comps.push(na("macros", "This day's Strava activity is no longer stored, so carbs and fat aren't scored."));
  else if (!t.carbs_g || !t.fat_g) comps.push(na("macros", "No carb/fat targets."));
  else {
    const rc = (d.totals.carbs_g ?? 0) / t.carbs_g;
    const rf = (d.totals.fat_g ?? 0) / t.fat_g;
    if (inProgress && rc <= 1.1 && rf <= 1.1) comps.push(pending("macros", "Carbs and fat still in progress."));
    else comps.push(ok("macros", Math.round((closeness(rc, 1.5) + closeness(rf, 1.5)) / 2), "Carbs and fat compared with your targets."));
  }

  // Fiber & configured limits
  const parts: number[] = [];
  const notes: string[] = [];
  if (t.fiber_g && d.totals.fiberKnown) {
    const r = (d.totals.fiber_g ?? 0) / t.fiber_g;
    if (!(inProgress && r < 0.9)) {
      parts.push(reachScore(r, 99));
      notes.push(`Fiber ${Math.round(d.totals.fiber_g ?? 0)}g of ${Math.round(t.fiber_g)}g.`);
    }
  }
  if (t.sat_fat_max_g && d.totals.sat_fat_g !== null) parts.push(limitScore(d.totals.sat_fat_g, t.sat_fat_max_g));
  if (t.sodium_max_mg && d.totals.sodium_mg !== null) parts.push(limitScore(d.totals.sodium_mg, t.sodium_max_mg));
  if (parts.length) comps.push(ok("fiber", Math.round(parts.reduce((a, b) => a + b, 0) / parts.length), notes.join(" ") || "Within your configured limits."));
  else if (inProgress && t.fiber_g) comps.push(pending("fiber", "Fiber still in progress."));
  else comps.push(na("fiber", t.fiber_g ? "Fiber wasn't recorded for these foods." : "No fiber target."));

  // Hydration
  if (!t.water_ml || !d.tracksWater) comps.push(na("hydration", "Water isn't being tracked."));
  else {
    const r = d.water_ml / t.water_ml;
    if (inProgress && r < 1) comps.push(pending("hydration", `${Math.round(r * 100)}% of your water goal so far.`));
    else comps.push(ok("hydration", reachScore(r, 99), r >= 0.9 ? "You reached your water goal." : `${Math.round(r * 100)}% of your water goal.`));
  }

  // Activity plan alignment (rest days are fully aligned; more exercise is not "better")
  if (d.plan === "rest") comps.push(ok("activity", 100, "Planned rest day — consistent with your plan."));
  else if (d.workoutsCompleted > 0) comps.push(ok("activity", 100, d.plan === "workout" || d.workoutsPlanned ? "You completed your planned workout." : "You logged a workout."));
  else if (d.plan === "workout" || d.workoutsPlanned > 0) {
    if (inProgress) comps.push(pending("activity", "Workout planned for today."));
    else comps.push(ok("activity", 50, "A planned workout wasn't marked complete."));
  } else comps.push(na("activity", "No activity plan for this day."));

  // Long-term weight trend (assessed over weeks, identical for every day in the period)
  comps.push(d.weight.score === null ? na("weight", d.weight.text) : ok("weight", d.weight.score, d.weight.text));

  return combine(d.date, d.status, comps);
}

function combine(date: string, status: DayInput["status"], comps: ComponentResult[]): DayScore {
  const assessed = comps.filter((c) => c.status === "assessed" && c.score !== null);
  const w = assessed.reduce((s, c) => s + SCORE_WEIGHTS[c.key], 0);
  const coverage = w / 100;
  const hasCalories = assessed.some((c) => c.key === "calories");
  const overall = coverage >= MIN_COVERAGE && hasCalories ? Math.round(assessed.reduce((s, c) => s + c.score! * SCORE_WEIGHTS[c.key], 0) / w) : null;
  return { date, overall, coverage, provisional: status === "in_progress" || coverage < 0.7, status, components: comps, version: SCORE_VERSION };
}

/** Long-term weight trend relative to the user's own goal. ratePerWeekKg from a smoothed trend. */
export function assessWeightTrend(goal: string | null, ratePerWeekKg: number | null, enoughData: boolean): WeightAssessment {
  if (!enoughData || ratePerWeekKg === null) return { score: null, text: "More weigh-ins over a few weeks are needed." };
  const r = ratePerWeekKg;
  const fmt = `${r >= 0 ? "+" : "−"}${Math.abs(r).toFixed(2)} kg/week`;
  switch (goal) {
    case "lose":
      if (r <= -0.1 && r >= -1.0) return { score: 100, text: `Gradual loss (${fmt}), in line with your goal.` };
      if (r < -1.0) return { score: 70, text: `Faster than about 1 kg/week (${fmt}) — a slower pace is easier to sustain.` };
      if (r <= 0.1) return { score: 60, text: `Roughly stable (${fmt}).` };
      return { score: 35, text: `Trending up (${fmt}) while your goal is to lose.` };
    case "gain_muscle":
      if (r >= 0.05 && r <= 0.5) return { score: 100, text: `Gradual gain (${fmt}), in line with your goal.` };
      if (r > 0.5) return { score: 70, text: `Gaining faster than ~0.5 kg/week (${fmt}).` };
      if (r >= -0.05) return { score: 60, text: `Roughly stable (${fmt}).` };
      return { score: 35, text: `Trending down (${fmt}) while your goal is to gain.` };
    case "maintain":
      if (Math.abs(r) <= 0.25) return { score: 100, text: `Stable (${fmt}).` };
      if (Math.abs(r) <= 0.5) return { score: 70, text: `Slight drift (${fmt}).` };
      return { score: 40, text: `Drifting (${fmt}) from maintenance.` };
    default:
      return { score: null, text: "Scale weight isn't scored for this goal (it can't show body composition)." };
  }
}

export function scoreLabel(score: number | null): string {
  if (score === null) return "Not enough information yet";
  if (score >= 90) return "Excellent consistency";
  if (score >= 75) return "Strong consistency";
  if (score >= 60) return "Building consistency";
  if (score >= 40) return "Room to improve";
  return "Getting started";
}

/** Period average over days with a finalized score (in-progress and unlogged days excluded). */
export function periodScore(days: DayScore[]): { score: number | null; days: number; components: Partial<Record<ComponentKey, number>> } {
  const done = days.filter((d) => d.status === "complete" && d.overall !== null);
  if (!done.length) return { score: null, days: 0, components: {} };
  const comps: Partial<Record<ComponentKey, number>> = {};
  for (const k of Object.keys(SCORE_WEIGHTS) as ComponentKey[]) {
    const vals = done.map((d) => d.components.find((c) => c.key === k)).filter((c): c is ComponentResult => Boolean(c && c.score !== null)).map((c) => c.score!);
    if (vals.length) comps[k] = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
  }
  return { score: Math.round(done.reduce((s, d) => s + d.overall!, 0) / done.length), days: done.length, components: comps };
}
