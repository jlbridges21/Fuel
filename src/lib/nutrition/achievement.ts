/**
 * Daily calorie-goal achievement (deterministic, goal-aware). Shared by the
 * Home calendar, the Health Score and Progress analytics.
 *
 * A day is "met" when intake ÷ (activity-adjusted, historically correct)
 * target falls inside a band that depends on the user's objective:
 * undereating isn't rewarded (especially when gaining), overeating isn't
 * rewarded when losing.
 */

/** "unjudged": over the base goal on a day whose Strava activity bonus has expired (can't tell). */
export type Achievement = "met" | "missed" | "insufficient" | "in_progress" | "future" | "unjudged";

export const GOAL_BANDS: Record<string, { low: number; high: number; label: string }> = {
  lose: { low: 0.88, high: 1.03, label: "within −12% / +3% of target" },
  gain_muscle: { low: 0.97, high: 1.1, label: "within −3% / +10% of target" },
  maintain: { low: 0.92, high: 1.08, label: "within ±8% of target" },
  recomp: { low: 0.92, high: 1.05, label: "within −8% / +5% of target" },
  performance: { low: 0.95, high: 1.1, label: "within −5% / +10% of target" },
  custom: { low: 0.9, high: 1.1, label: "within ±10% of target" },
};

export function bandFor(goal: string | null | undefined) {
  return GOAL_BANDS[goal ?? "custom"] ?? GOAL_BANDS.custom;
}

/** Below this share of the target, an unfinished past day is treated as incompletely logged. */
export const MIN_LOGGED_SHARE = 0.5;

export function dayAchievement(args: {
  date: string;
  today: string;
  goal: string | null | undefined;
  consumed: number | null;
  entries: number;
  target: number | null;
  markedComplete: boolean;
  /** The day's Strava activity bonus has expired (Strava's 7-day limit). */
  activityExpired?: boolean;
}): Achievement {
  const { date, today, consumed, entries, target, markedComplete } = args;
  if (date > today) return "future";
  if (!target || target <= 0) return date === today ? "in_progress" : "insufficient";
  const ratio = (consumed ?? 0) / target;
  const { low, high } = bandFor(args.goal);
  if (date === today && !markedComplete) return "in_progress";
  if (!entries) return "insufficient";
  // A past day with very little logged (and not marked done) is most likely unfinished logging.
  if (!markedComplete && ratio < MIN_LOGGED_SHARE) return "insufficient";
  if (ratio >= low && ratio <= high) return "met";
  // Over the goal, but the day's activity bonus (which would have raised the goal)
  // is no longer stored: don't call it missed. Under the goal stays missed —
  // a larger goal would only make that gap bigger.
  if (args.activityExpired && ratio > high) return "unjudged";
  return "missed";
}

/**
 * Ratio fed to the Health Score's closeness curve: exactly 1 (→ 100) inside the
 * goal band; outside it, distance from the band edge plus a 5% step so a day
 * shown as "missed" on the calendar never scores a perfect 100.
 */
export function bandedCalorieRatio(ratio: number, goal: string | null | undefined): number {
  const { low, high } = bandFor(goal);
  if (ratio >= low && ratio <= high) return 1;
  return ratio < low ? ratio / low - 0.05 : ratio / high + 0.05;
}
