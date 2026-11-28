import { dayOfWeek } from "../dates";

export interface GoalRow {
  id: string;
  effective_from: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  water_ml: number | null;
  sugar_max_g: number | null;
  sat_fat_max_g: number | null;
  sodium_max_mg: number | null;
  cholesterol_max_mg: number | null;
  macro_mode: "auto" | "grams" | "percent";
  day_overrides: Record<string, Partial<Pick<GoalRow, "calories" | "protein_g" | "carbs_g" | "fat_g">>>;
  weekly_budget_enabled: boolean;
  exercise_adjust_enabled: boolean;
  source?: string;
}

export interface DayTargets {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  water_ml: number | null;
  sugar_max_g: number | null;
  sat_fat_max_g: number | null;
  sodium_max_mg: number | null;
  cholesterol_max_mg: number | null;
  goal_id: string;
  is_override: boolean;
}

/**
 * Select the goal version in effect for a date: the latest version whose
 * effective_from ≤ date. Dates before the first version fall back to the
 * earliest version (so historical days logged before goals existed still
 * have a sensible target).
 */
export function goalForDate(goals: GoalRow[], date: string): GoalRow | null {
  if (!goals.length) return null;
  const sorted = [...goals].sort((a, b) => a.effective_from.localeCompare(b.effective_from));
  let chosen: GoalRow | null = null;
  for (const g of sorted) {
    if (g.effective_from <= date) chosen = g;
    else break;
  }
  return chosen ?? sorted[0];
}

export function targetsForDate(goals: GoalRow[], date: string): DayTargets | null {
  const g = goalForDate(goals, date);
  if (!g) return null;
  const override = g.day_overrides?.[String(dayOfWeek(date))];
  return {
    calories: Number(override?.calories ?? g.calories),
    protein_g: Number(override?.protein_g ?? g.protein_g),
    carbs_g: Number(override?.carbs_g ?? g.carbs_g),
    fat_g: Number(override?.fat_g ?? g.fat_g),
    fiber_g: g.fiber_g === null ? null : Number(g.fiber_g),
    water_ml: g.water_ml === null ? null : Number(g.water_ml),
    sugar_max_g: g.sugar_max_g,
    sat_fat_max_g: g.sat_fat_max_g,
    sodium_max_mg: g.sodium_max_mg,
    cholesterol_max_mg: g.cholesterol_max_mg,
    goal_id: g.id,
    is_override: Boolean(override && Object.keys(override).length),
  };
}

export interface WeeklyBudget {
  weeklyTarget: number;
  consumed: number;
  remaining: number;
  loggedDays: number;
  averageDaily: number | null;
  plannedToDate: number;
}

/**
 * Weekly budget is informational. Remaining calories are NOT redistributed
 * into new daily targets (avoids encouraging compensatory eating).
 */
export function weeklyBudget(
  days: Array<{ date: string; calories: number | null; target: number | null; logged: boolean }>,
  today: string,
): WeeklyBudget {
  const weeklyTarget = days.reduce((s, d) => s + (d.target ?? 0), 0);
  const consumed = days.reduce((s, d) => s + (d.logged ? d.calories ?? 0 : 0), 0);
  const logged = days.filter((d) => d.logged);
  const plannedToDate = days.filter((d) => d.date <= today).reduce((s, d) => s + (d.target ?? 0), 0);
  return {
    weeklyTarget,
    consumed,
    remaining: weeklyTarget - consumed,
    loggedDays: logged.length,
    averageDaily: logged.length ? consumed / logged.length : null,
    plannedToDate,
  };
}

/** Exercise adjustment: only added when the user enabled it; capped for safety. */
export function exerciseAdjustment(enabled: boolean, exerciseCalories: number): number {
  if (!enabled || exerciseCalories <= 0) return 0;
  // Count half of logged exercise calories (estimates tend to overshoot and the
  // activity multiplier already includes some activity), max 1000/day.
  return Math.min(Math.round(exerciseCalories * 0.5), 1000);
}
