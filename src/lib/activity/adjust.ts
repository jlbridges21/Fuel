/**
 * Unified activity-based nutrition adjustment engine (deterministic, no AI).
 * Base goals are never modified; adjustments are derived per day from:
 *   - the activity settings version in effect on that date,
 *   - imported daily activity from the ONE primary source (never summed across sources),
 *   - manual workouts (planned / completed).
 */
import type { DayTargets } from "../nutrition/goals";

export type ActivityMode = "fixed" | "wearable" | "manual";
export type PrimarySource = "manual" | "apple_health" | "garmin";

export interface ActivitySettings {
  effective_from: string;
  primary_source: PrimarySource;
  mode: ActivityMode;
  eat_back_pct: number;
  baseline_kcal: number;
  workout_allowance_kcal: number;
  base_includes: "excludes_workouts" | "includes_routine" | "unknown";
  planned_adjust: boolean;
  max_adjust_kcal: number | null;
  macro_mode: "calories" | "carbs" | "carbs_fats" | "custom";
  carb_pct: number;
  fat_pct: number;
}

export const DEFAULT_ACTIVITY_SETTINGS: ActivitySettings = {
  effective_from: "2000-01-01",
  primary_source: "manual",
  mode: "fixed",
  eat_back_pct: 50,
  baseline_kcal: 0,
  workout_allowance_kcal: 0,
  base_includes: "unknown",
  planned_adjust: true,
  max_adjust_kcal: null,
  macro_mode: "calories",
  carb_pct: 70,
  fat_pct: 30,
};

export const EAT_BACK_PRESETS = [
  { label: "Conservative", value: 25 },
  { label: "Balanced", value: 50 },
  { label: "Active performance", value: 75 },
  { label: "Full adjustment", value: 100 },
];

/** Settings version in effect on a date (latest effective_from ≤ date). Defaults to "fixed". */
export function settingsForDate(versions: ActivitySettings[], date: string): ActivitySettings {
  let chosen: ActivitySettings | null = null;
  for (const v of [...versions].sort((a, b) => a.effective_from.localeCompare(b.effective_from))) {
    if (v.effective_from <= date) chosen = v;
  }
  return chosen ? normalizeSettings(chosen) : DEFAULT_ACTIVITY_SETTINGS;
}

export function normalizeSettings(s: ActivitySettings): ActivitySettings {
  return {
    ...s,
    eat_back_pct: Number(s.eat_back_pct),
    baseline_kcal: Number(s.baseline_kcal),
    workout_allowance_kcal: Number(s.workout_allowance_kcal),
    max_adjust_kcal: s.max_adjust_kcal === null || s.max_adjust_kcal === undefined ? null : Number(s.max_adjust_kcal),
    carb_pct: Number(s.carb_pct),
    fat_pct: Number(s.fat_pct),
  };
}

export interface ImportedDay {
  source: "apple_health" | "garmin";
  local_date: string;
  active_kcal: number | null;
  steps?: number | null;
  exercise_min?: number | null;
  synced_at: string;
}

export interface WorkoutForAdjust {
  id: string;
  status: "planned" | "completed" | "cancelled";
  calories: number | null; // net active estimate or user/imported value
  source: "manual" | "apple_health" | "garmin";
  matched_entry_id?: string | null;
}

export interface Adjustment {
  mode: ActivityMode;
  base: { calories: number; protein_g: number; carbs_g: number; fat_g: number };
  /** From activity that has actually happened. */
  actual: number;
  /** Additional provisional amount from planned (not yet completed) workouts. */
  planned: number;
  total: number;
  adjusted: { calories: number; protein_g: number; carbs_g: number; fat_g: number };
  extraCarbs: number;
  extraFat: number;
  provisional: boolean;
  capped: boolean;
  /** Why no adjustment was applied (if none). */
  note: string | null;
  detail: {
    activeKcal: number | null;
    baseline: number;
    eligibleActual: number;
    eligibleProjected: number;
    pct: number;
    completedKcal: number;
    plannedKcal: number;
    allowance: number;
  };
}

const sumKcal = (ws: WorkoutForAdjust[]) => ws.reduce((s, w) => s + (w.calories && w.calories > 0 ? w.calories : 0), 0);

export function computeAdjustment(args: {
  targets: Pick<DayTargets, "calories" | "protein_g" | "carbs_g" | "fat_g">;
  settings: ActivitySettings;
  date: string;
  imported: ImportedDay | null; // must already be from the primary source
  workouts: WorkoutForAdjust[];
}): Adjustment {
  const { targets, settings: s, date } = args;
  const base = { calories: targets.calories, protein_g: targets.protein_g, carbs_g: targets.carbs_g, fat_g: targets.fat_g };
  const pct = Math.max(0, Math.min(100, s.eat_back_pct)) / 100;
  // Manual completed workouts that were matched to an imported workout are represented by the import.
  const live = args.workouts.filter((w) => w.status !== "cancelled" && !w.matched_entry_id);
  const completed = live.filter((w) => w.status === "completed");
  const planned = live.filter((w) => w.status === "planned");
  const completedKcal = sumKcal(completed);
  const plannedKcal = s.planned_adjust ? sumKcal(planned) : 0;

  let eligibleActual = 0;
  let eligibleProjected = 0;
  let note: string | null = null;
  let activeKcal: number | null = null;
  const allowance = s.workout_allowance_kcal;

  if (s.mode === "wearable") {
    const imp = args.imported && args.imported.local_date === date && args.imported.source === s.primary_source ? args.imported : null;
    activeKcal = imp?.active_kcal ?? null;
    if (activeKcal === null) {
      note = s.primary_source === "manual" ? "Choose Garmin or Apple Health as your activity source." : "No activity synced for this day yet.";
    } else {
      // Imported all-day active energy already includes any workouts — manual workouts are not added on top.
      eligibleActual = Math.max(0, activeKcal - s.baseline_kcal);
      // Planned workouts not yet reflected: compare projected end-of-day vs current (never double counts).
      eligibleProjected = Math.max(eligibleActual, Math.max(0, activeKcal + plannedKcal - s.baseline_kcal));
    }
  } else if (s.mode === "manual") {
    eligibleActual = Math.max(0, completedKcal - allowance);
    eligibleProjected = Math.max(eligibleActual, Math.max(0, completedKcal + plannedKcal - allowance));
    if (completedKcal + plannedKcal === 0) note = "No workouts logged for this day.";
  } else {
    note = "Activity doesn't change your goals (fixed goals).";
  }

  let actual = eligibleActual * pct;
  let total = eligibleProjected * pct;
  let capped = false;
  if (s.max_adjust_kcal !== null && total > s.max_adjust_kcal) {
    total = s.max_adjust_kcal;
    actual = Math.min(actual, s.max_adjust_kcal);
    capped = true;
  }
  actual = Math.round(actual);
  total = Math.round(total);
  const plannedPart = Math.max(0, total - actual);

  let extraCarbs = 0;
  let extraFat = 0;
  if (total > 0) {
    if (s.macro_mode === "carbs") extraCarbs = total / 4;
    else if (s.macro_mode === "carbs_fats" || s.macro_mode === "custom") {
      const c = s.carb_pct / 100;
      const f = s.fat_pct / 100;
      const norm = c + f > 1 ? c + f : 1;
      extraCarbs = (total * (c / norm)) / 4;
      extraFat = (total * (f / norm)) / 9;
    }
  }

  return {
    mode: s.mode,
    base,
    actual,
    planned: plannedPart,
    total,
    adjusted: {
      calories: base.calories + total,
      protein_g: base.protein_g,
      carbs_g: Math.round(base.carbs_g + extraCarbs),
      fat_g: Math.round(base.fat_g + extraFat),
    },
    extraCarbs: Math.round(extraCarbs),
    extraFat: Math.round(extraFat),
    provisional: plannedPart > 0,
    capped,
    note: total > 0 ? null : note,
    detail: { activeKcal, baseline: s.baseline_kcal, eligibleActual, eligibleProjected, pct: pct * 100, completedKcal, plannedKcal, allowance },
  };
}

/**
 * Suggested activity baseline for wearable mode, from how the base goal was set.
 * Activity-multiplier TDEE already includes typical daily movement. We only
 * suggest a number when the goal was calculated by Fuel; otherwise null.
 */
export function suggestBaseline(activityLevel: string | null, goalSource: string | undefined): number | null {
  if (goalSource !== "calculated" || !activityLevel) return null;
  const table: Record<string, number> = { sedentary: 250, light: 400, moderate: 550, very: 750, extreme: 950 };
  return table[activityLevel] ?? null;
}

/** Suggested eat-back percentage from the user's goal (a starting point only). */
export function suggestEatBack(goal: string | null): number {
  if (goal === "lose") return 25;
  if (goal === "performance" || goal === "gain_muscle") return 75;
  return 50;
}

/**
 * Match a manual planned/completed workout to an imported workout:
 * same activity and date, start within 3 h, and duration/distance within 35%.
 * Returns "match" / "uncertain" / "none".
 */
export function matchWorkout(
  planned: { activity: string; local_date: string; logged_at: string; duration_min: number | null; distance_km: number | null },
  imported: { activity: string; local_date: string; logged_at: string; duration_min: number | null; distance_km: number | null },
): "match" | "uncertain" | "none" {
  if (planned.activity !== imported.activity || planned.local_date !== imported.local_date) return "none";
  const close = (a: number | null, b: number | null) => (a && b ? Math.abs(a - b) / Math.max(a, b) <= 0.35 : null);
  const hours = Math.abs(new Date(planned.logged_at).getTime() - new Date(imported.logged_at).getTime()) / 3_600_000;
  const checks = [close(planned.distance_km, imported.distance_km), close(planned.duration_min, imported.duration_min)].filter((x) => x !== null);
  if (checks.length && checks.every(Boolean) && hours <= 3) return "match";
  if (checks.some((x) => x === false)) return "uncertain";
  return hours <= 6 ? "match" : "uncertain";
}

/** Staleness for display: imported data for TODAY older than 3 hours is "older". */
export function freshness(syncedAt: string | null, now = new Date()): "fresh" | "older" | "none" {
  if (!syncedAt) return "none";
  return now.getTime() - new Date(syncedAt).getTime() < 3 * 3_600_000 ? "fresh" : "older";
}
