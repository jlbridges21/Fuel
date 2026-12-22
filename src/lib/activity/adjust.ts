/**
 * Unified activity-based nutrition adjustment engine (deterministic, no AI).
 * Base goals are never modified; adjustments are derived per day from:
 *   - the activity settings version in effect on that date,
 *   - imported daily activity from the ONE primary source (never summed across sources),
 *   - manual workouts (planned / completed).
 */
import { fuelingShift, type FuelingShift, type TrainingDay } from "../nutrition/fueling";
import type { DayTargets } from "../nutrition/goals";

export type ActivityMode = "fixed" | "wearable" | "manual" | "override";
export type PrimarySource = "manual" | "apple_health" | "garmin" | "strava";
export type ImportSource = Exclude<PrimarySource, "manual">;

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
  protein_pct?: number;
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
  macro_mode: "carbs_fats",
  protein_pct: 0,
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
    protein_pct: Number(s.protein_pct ?? 0),
    carb_pct: Number(s.carb_pct),
    fat_pct: Number(s.fat_pct),
  };
}

export interface ImportedDay {
  source: "apple_health" | "garmin" | "strava";
  local_date: string;
  active_kcal: number | null;
  steps?: number | null;
  exercise_min?: number | null;
  synced_at: string;
}

export interface WorkoutForAdjust {
  id: string;
  status: "planned" | "completed" | "cancelled";
  /** As stored: wearable-reported, Point & Eat estimate (net), or user-entered. */
  calories: number | null;
  source: PrimarySource;
  calories_source?: "manual" | "estimate" | "imported";
  external_id?: string | null;
  /** Provenance from the source (e.g. Strava's copy of a Garmin activity carries the Garmin id). */
  source_meta?: { garminActivityId?: string | null } | null;
  matched_entry_id?: string | null;
  override_kcal?: number | null;
  excluded?: boolean;
  activity?: string;
  duration_min?: number | null;
  logged_at?: string;
}

/** Where a workout's counted calories came from. */
export type CalorieBasis = "override" | "wearable_gross" | "wearable" | "estimate" | "manual" | "unknown";

export const CALORIE_BASIS_LABEL: Record<CalorieBasis, string> = {
  override: "Your override",
  wearable_gross: "Watch-reported, minus resting",
  wearable: "Watch-reported",
  estimate: "Point & Eat estimate",
  manual: "Entered by you",
  unknown: "Calories unknown",
};

/** Resting energy ≈ 1 kcal per kg per hour (1 MET), the same convention as the estimate engine. */
const restingKcal = (bodyKg: number | null, minutes: number) => ((bodyKg ?? 80) * minutes) / 60;

/**
 * Exercise energy a workout adds ABOVE resting (the energy you'd have burned anyway).
 * Garmin's per-activity "calories" are gross (they include resting energy during
 * the activity), so resting energy for the duration is subtracted. Point & Eat's own
 * estimates are already net. A user override always wins.
 */
export function workoutNetKcal(w: WorkoutForAdjust, bodyKg: number | null): { kcal: number | null; basis: CalorieBasis; reported: number | null } {
  if (w.override_kcal !== null && w.override_kcal !== undefined) return { kcal: Math.max(0, w.override_kcal), basis: "override", reported: w.calories };
  if (w.calories === null || w.calories === undefined) return { kcal: null, basis: "unknown", reported: null };
  if (w.source === "garmin" && (w.calories_source ?? "imported") === "imported") {
    const rest = w.duration_min ? restingKcal(bodyKg, w.duration_min) : 0;
    return { kcal: Math.max(0, Math.round(w.calories - rest)), basis: "wearable_gross", reported: w.calories };
  }
  // Apple Health active energy and Strava-reported calories are used as reported.
  if ((w.source === "apple_health" || w.source === "strava") && (w.calories_source ?? "imported") === "imported") return { kcal: w.calories, basis: "wearable", reported: w.calories };
  return { kcal: w.calories, basis: w.calories_source === "manual" ? "manual" : "estimate", reported: w.calories };
}

/** When the same session arrives from several services, the most direct source wins. */
const IMPORT_RANK: Record<ImportSource, number> = { garmin: 0, strava: 1, apple_health: 2 };

/**
 * Two imported workouts from different services that are the same session:
 * Strava's copy names the Garmin activity it came from, or the activity matches,
 * starts within 20 minutes and lasts about as long.
 */
export function sameImportedSession(a: Pick<WorkoutForAdjust, "source" | "external_id" | "source_meta" | "activity" | "logged_at" | "duration_min">, b: typeof a): boolean {
  if (a.source === b.source || a.source === "manual" || b.source === "manual") return false;
  const ga = a.source_meta?.garminActivityId;
  const gb = b.source_meta?.garminActivityId;
  if ((ga && b.source === "garmin" && b.external_id === ga) || (gb && a.source === "garmin" && a.external_id === gb)) return true;
  if (a.activity !== b.activity) return false;
  const t = (w: typeof a) => (w.logged_at ? new Date(w.logged_at).getTime() : NaN);
  if (!(Math.abs(t(a) - t(b)) <= 20 * 60_000)) return false;
  const da = a.duration_min ?? null;
  const db = b.duration_min ?? null;
  return !(da && db) || Math.abs(da - db) / Math.max(da, db) <= 0.25;
}

/** Keep one copy of each imported session, preferring Garmin, then Strava, then Apple Health. */
export function dedupeImports<T extends WorkoutForAdjust>(imports: T[]): T[] {
  const kept: T[] = [];
  for (const w of [...imports].sort((x, y) => IMPORT_RANK[x.source as ImportSource] - IMPORT_RANK[y.source as ImportSource])) {
    if (!kept.some((k) => sameImportedSession(k, w))) kept.push(w);
  }
  return kept;
}

/**
 * Completed workouts another connected service has but the primary source doesn't,
 * so they don't count toward the goal. Used to offer switching the primary source.
 *  - sessions the user excluded at the primary source, or that already count through
 *    a linked manual entry, aren't missing;
 *  - Garmin and Strava are only judged once they've synced after the workout ended
 *    (`primarySyncedAt`; null = not connected or failing, so there's nothing to wait for).
 */
export function missingFromPrimary<T extends WorkoutForAdjust>(all: T[], primary: PrimarySource, primarySyncedAt: string | null): T[] {
  if (primary === "manual") return [];
  const own = all.filter((w) => w.source === primary && w.status !== "cancelled");
  const linked = new Set(all.filter((w) => w.source === "manual" && w.status !== "cancelled" && !w.excluded && w.matched_entry_id).map((w) => w.matched_entry_id));
  const synced = primary === "apple_health" || !primarySyncedAt ? Infinity : new Date(primarySyncedAt).getTime();
  return all.filter((w) => {
    if (w.source === "manual" || w.source === primary || w.status !== "completed" || w.excluded || linked.has(w.id)) return false;
    const end = w.logged_at ? new Date(w.logged_at).getTime() + (w.duration_min ?? 0) * 60_000 : 0;
    return end <= synced && !own.some((p) => sameImportedSession(p, w));
  });
}

/**
 * The workouts that count for a day — each real session exactly once:
 *  - cancelled and excluded workouts are dropped, as are manual entries linked to an imported workout;
 *  - with a wearable primary source, only that source's imports are used (Garmin
 *    often also writes to Apple Health and Strava);
 *  - otherwise a session imported from several services counts once (Garmin > Strava > Apple Health).
 */
export function countedWorkouts(all: WorkoutForAdjust[], primary: PrimarySource): WorkoutForAdjust[] {
  const alive = all.filter((w) => w.status !== "cancelled" && !w.excluded);
  let imports = alive.filter((w) => w.source !== "manual");
  if (primary !== "manual") imports = imports.filter((w) => w.source === primary);
  else imports = dedupeImports(imports);
  const importIds = new Set(imports.map((w) => w.id));
  // Imports represented by a counted one: itself, or another service's copy of the same session.
  const covered = new Set(alive.filter((w) => w.source !== "manual" && (importIds.has(w.id) || imports.some((k) => sameImportedSession(k, w)))).map((w) => w.id));
  // A manual entry linked to an import is represented by it — but only while that session still counts.
  const manual = alive.filter((w) => w.source === "manual" && !(w.matched_entry_id && covered.has(w.matched_entry_id)));
  return all.filter((w) => importIds.has(w.id) || manual.includes(w));
}

export interface CountedWorkout {
  id: string;
  status: "planned" | "completed";
  activity: string | null;
  source: WorkoutForAdjust["source"];
  kcal: number | null;
  reported: number | null;
  basis: CalorieBasis;
}

export type AdjustmentBasis = "none" | "all_day" | "workouts" | "override";

/**
 * Strava's API Policy (§5.5, §6.2) lets Point & Eat keep Strava data — and anything
 * derived from it, like a day's activity bonus — for at most `retentionDays`.
 * Returns the latest date (yyyy-mm-dd, UTC) whose Strava activity is no longer
 * stored. Server and client use the same rule, so both agree on the cut-off.
 */
export function stravaExpiredOnOrBefore(now: Date, retentionDays: number): string {
  return new Date(now.getTime() - retentionDays * 86_400_000).toISOString().slice(0, 10);
}

export const STRAVA_EXPIRED_NOTE = "This day's activity came from Strava, which Point & Eat can only keep for 7 days, so its activity bonus is no longer shown. The day isn't judged as over your goal.";

export interface Adjustment {
  mode: ActivityMode;
  base: { calories: number; protein_g: number; carbs_g: number; fat_g: number };
  /** From activity that has actually happened. */
  actual: number;
  /** Additional provisional amount from planned (not yet completed) workouts. */
  planned: number;
  total: number;
  adjusted: { calories: number; protein_g: number; carbs_g: number; fat_g: number };
  extraProtein: number;
  extraCarbs: number;
  extraFat: number;
  provisional: boolean;
  capped: boolean;
  /** Which data the actual adjustment is based on. */
  basis: AdjustmentBasis;
  /** Why no adjustment was applied (if none), or a caveat about the data used. */
  note: string | null;
  /**
   * The day's activity source was Strava and its data has passed Strava's
   * retention limit: the bonus can't be shown, so calorie outcomes above the
   * base goal aren't judged. Based only on the user's own settings and the date.
   */
  expired: boolean;
  /** Training-aware macros (calories unchanged): already included in `adjusted`. */
  fueling: FuelingShift | null;
  detail: {
    activeKcal: number | null;
    baseline: number;
    eligibleActual: number;
    eligibleProjected: number;
    pct: number;
    completedKcal: number;
    plannedKcal: number;
    allowance: number;
    dayOverride: number | null;
    workouts: CountedWorkout[];
  };
}

/**
 * Single calculation used by the server, the Home screen and previews.
 *
 *  Automatic (wearable):  eligible = max( active − baseline , workout exercise − usual exercise )
 *     All-day active energy already contains the day's workouts, so the two are
 *     never added together; the larger covers a watch summary that lags behind a
 *     just-synced workout, and workouts alone are used when all-day data is missing.
 *  Workout-based (manual): eligible = workout exercise − usual exercise
 *  Override:               eligible = the calories you entered for that day
 *  A per-day override replaces the calculation in every adjusting mode.
 *  adjustment = eligible × eat-back %, optionally capped; protein unchanged unless configured.
 */
export function computeAdjustment(args: {
  targets: Pick<DayTargets, "calories" | "protein_g" | "carbs_g" | "fat_g">;
  settings: ActivitySettings;
  date: string;
  imported: ImportedDay | null; // must already be from the primary source
  workouts: WorkoutForAdjust[]; // every workout for the date; filtering happens here
  bodyKg?: number | null;
  dayOverride?: number | null;
  /** Latest date whose Strava data has expired (see stravaExpiredOnOrBefore). */
  stravaExpiredOnOrBefore?: string | null;
  /** Training today/tomorrow for carb/protein shifts (omit to skip). */
  training?: { today: TrainingDay | null; tomorrow: TrainingDay | null } | null;
}): Adjustment {
  const { targets, settings: s, date } = args;
  const base = { calories: targets.calories, protein_g: targets.protein_g, carbs_g: targets.carbs_g, fat_g: targets.fat_g };
  const pct = Math.max(0, Math.min(100, s.eat_back_pct)) / 100;
  // A per-day override is the user's own number, so it never expires.
  const expired =
    s.primary_source === "strava" &&
    (s.mode === "wearable" || s.mode === "manual") &&
    (args.dayOverride ?? null) === null &&
    Boolean(args.stravaExpiredOnOrBefore) &&
    date <= args.stravaExpiredOnOrBefore!;
  // Past the limit, any Strava rows the daily cleanup hasn't removed yet are ignored too.
  const workoutsIn = expired ? args.workouts.filter((w) => w.source !== "strava") : args.workouts;
  const counted: CountedWorkout[] = countedWorkouts(workoutsIn, s.primary_source).map((w) => {
    const n = workoutNetKcal(w, args.bodyKg ?? null);
    return { id: w.id, status: w.status === "planned" ? "planned" : "completed", activity: w.activity ?? null, source: w.source, kcal: n.kcal, reported: n.reported, basis: n.basis };
  });
  const sum = (ws: CountedWorkout[]) => ws.reduce((a, w) => a + (w.kcal && w.kcal > 0 ? w.kcal : 0), 0);
  const completedKcal = Math.round(sum(counted.filter((w) => w.status === "completed")));
  const plannedKcal = s.planned_adjust ? Math.round(sum(counted.filter((w) => w.status === "planned"))) : 0;
  const allowance = s.workout_allowance_kcal;
  const dayOverride = args.dayOverride ?? null;

  let eligibleActual = 0;
  let eligibleProjected = 0;
  let note: string | null = null;
  let basis: AdjustmentBasis = "none";
  const imp = !expired && args.imported && args.imported.local_date === date && args.imported.source === s.primary_source ? args.imported : null;
  const activeKcal = imp?.active_kcal ?? null;
  const fromWorkouts = Math.max(0, completedKcal - allowance);
  const projectedWorkouts = Math.max(0, completedKcal + plannedKcal - allowance);

  if (s.mode === "fixed") {
    note = "Activity is shown but doesn't change your goals.";
  } else if (dayOverride !== null) {
    eligibleActual = eligibleProjected = Math.max(0, dayOverride);
    basis = "override";
  } else if (s.mode === "override") {
    note = "Enter extra activity calories for this day to adjust your goal.";
  } else if (s.mode === "wearable") {
    if (s.primary_source === "manual") note = "Choose a connected activity source, or use workout-based adjustment.";
    if (activeKcal !== null) {
      const fromDay = Math.max(0, activeKcal - s.baseline_kcal);
      eligibleActual = Math.max(fromDay, fromWorkouts);
      basis = fromDay >= fromWorkouts ? (fromDay > 0 ? "all_day" : fromWorkouts > 0 ? "workouts" : "all_day") : "workouts";
      eligibleProjected = Math.max(eligibleActual, Math.max(0, activeKcal + plannedKcal - s.baseline_kcal), projectedWorkouts);
    } else {
      eligibleActual = fromWorkouts;
      eligibleProjected = Math.max(eligibleActual, projectedWorkouts);
      basis = completedKcal > 0 ? "workouts" : "none";
      if (s.primary_source !== "manual") note = completedKcal + plannedKcal > 0 ? "All-day activity isn't available for this day, so workout calories are used." : "No activity synced for this day yet.";
    }
  } else {
    eligibleActual = fromWorkouts;
    eligibleProjected = Math.max(eligibleActual, projectedWorkouts);
    basis = completedKcal > 0 ? "workouts" : "none";
    if (completedKcal + plannedKcal === 0) note = "No workouts for this day.";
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

  let extraProtein = 0;
  let extraCarbs = 0;
  let extraFat = 0;
  if (total > 0) {
    if (s.macro_mode === "carbs") extraCarbs = total / 4;
    else if (s.macro_mode === "carbs_fats" || s.macro_mode === "custom") {
      const p = s.macro_mode === "custom" ? (s.protein_pct ?? 0) / 100 : 0;
      const c = s.carb_pct / 100;
      const f = s.fat_pct / 100;
      const norm = p + c + f > 1 ? p + c + f : 1;
      extraProtein = (total * (p / norm)) / 4;
      extraCarbs = (total * (c / norm)) / 4;
      extraFat = (total * (f / norm)) / 9;
    }
  }

  const adjusted = {
    calories: base.calories + total,
    protein_g: Math.round(base.protein_g + extraProtein),
    carbs_g: Math.round(base.carbs_g + extraCarbs),
    fat_g: Math.round(base.fat_g + extraFat),
  };
  const fueling = args.training ? fuelingShift(adjusted, args.bodyKg ?? null, args.training.today, args.training.tomorrow) : null;
  if (fueling) {
    adjusted.protein_g += fueling.protein;
    adjusted.carbs_g += fueling.carbs;
    adjusted.fat_g += fueling.fat;
  }

  return {
    mode: s.mode,
    base,
    actual,
    planned: plannedPart,
    total,
    adjusted,
    extraProtein: Math.round(extraProtein),
    extraCarbs: Math.round(extraCarbs),
    extraFat: Math.round(extraFat),
    provisional: plannedPart > 0,
    capped,
    basis,
    note: expired ? STRAVA_EXPIRED_NOTE : total > 0 ? (basis === "workouts" && s.mode === "wearable" && activeKcal === null ? note : null) : note,
    expired,
    fueling,
    detail: { activeKcal, baseline: s.baseline_kcal, eligibleActual, eligibleProjected, pct: pct * 100, completedKcal, plannedKcal, allowance, dayOverride, workouts: counted },
  };
}

/**
 * Suggested activity baseline for wearable mode, from how the base goal was set.
 * Activity-multiplier TDEE already includes typical daily movement. We only
 * suggest a number when the goal was calculated by Point & Eat; otherwise null.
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
