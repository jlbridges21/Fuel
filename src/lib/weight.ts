/**
 * Weight analytics (deterministic). Representative daily weight = average of
 * that day's (non-excluded) weigh-ins; the trend is a gap-aware EWMA
 * (see smoothWeights). Rates come from a least-squares fit of the trend.
 */
import { addDaysIso, daysBetween } from "./dates";
import { smoothWeights, trendSlope } from "./nutrition/trends";

export interface WeighIn {
  id?: string;
  local_date: string;
  weight_kg: number;
  excluded?: boolean;
}

export const WEIGHT_RANGES = [
  { key: "1w", label: "1W", days: 7 },
  { key: "1m", label: "1M", days: 30 },
  { key: "3m", label: "3M", days: 90 },
  { key: "6m", label: "6M", days: 182 },
  { key: "1y", label: "1Y", days: 365 },
  { key: "all", label: "All", days: null },
  { key: "custom", label: "Custom", days: null },
] as const;

export interface WeightStats {
  count: number;
  days: number;
  start: number | null;
  end: number | null;
  change: number | null;
  changePct: number | null;
  high: number | null;
  low: number | null;
  avg: number | null;
  /** Smoothed trend rate in kg/week; null when not enough data for a meaningful rate. */
  weeklyRate: number | null;
}

export function weightStats(all: WeighIn[], start: string, end: string): WeightStats {
  const inRange = all.filter((w) => !w.excluded && w.local_date >= start && w.local_date <= end);
  const daily = smoothWeights(inRange.map((w) => ({ date: w.local_date, weight_kg: w.weight_kg })));
  if (!daily.length) return { count: 0, days: 0, start: null, end: null, change: null, changePct: null, high: null, low: null, avg: null, weeklyRate: null };
  const vals = daily.map((d) => d.weight_kg);
  const first = vals[0];
  const last = vals[vals.length - 1];
  // Trend over the full history (so the start of the range isn't a cold start), rate within range.
  const fullTrend = smoothWeights(all.filter((w) => !w.excluded && w.local_date <= end).map((w) => ({ date: w.local_date, weight_kg: w.weight_kg })));
  const span = daysBetween(daily[0].date, daily[daily.length - 1].date);
  const windowDays = Math.max(7, daysBetween(start, end));
  const slope = daily.length >= 4 && span >= 10 ? trendSlope(fullTrend.filter((p) => p.date >= start), windowDays) : null;
  return {
    count: inRange.length,
    days: daily.length,
    start: first,
    end: last,
    change: daily.length >= 2 ? last - first : null,
    changePct: daily.length >= 2 ? ((last - first) / first) * 100 : null,
    high: Math.max(...vals),
    low: Math.min(...vals),
    avg: vals.reduce((a, b) => a + b, 0) / vals.length,
    weeklyRate: slope === null ? null : slope * 7,
  };
}

export function rangeStart(key: string, today: string, firstDate: string | null): string {
  const r = WEIGHT_RANGES.find((x) => x.key === key);
  if (r?.days) return addDaysIso(today, -(r.days - 1));
  return firstDate ?? today;
}

export interface GoalProgress {
  kind: "directional" | "maintenance" | "none";
  start: number | null;
  current: number | null;
  goal: number | null;
  remaining: number | null;
  pct: number | null;
  withinRange?: boolean;
}

/** Progress toward a goal weight (handles loss and gain; maintenance uses ±1.5 kg range). */
export function goalProgress(start: number | null, current: number | null, goal: number | null, goalType: string | null): GoalProgress {
  if (current === null) return { kind: "none", start, current, goal, remaining: null, pct: null };
  if (goalType === "maintain") {
    const ref = goal ?? start;
    if (ref === null) return { kind: "none", start, current, goal, remaining: null, pct: null };
    return { kind: "maintenance", start, current, goal: ref, remaining: current - ref, pct: null, withinRange: Math.abs(current - ref) <= 1.5 };
  }
  if (goal === null || start === null) return { kind: "none", start, current, goal, remaining: null, pct: null };
  const total = goal - start;
  const done = current - start;
  const pct = Math.abs(total) < 0.1 ? 100 : Math.max(0, Math.min(100, (done / total) * 100));
  return { kind: "directional", start, current, goal, remaining: goal - current, pct };
}

/** Flags a likely typo: >5% away from the most recent weigh-in within 14 days. */
export function isUnusualWeight(newKg: number, recent: WeighIn[], date: string): boolean {
  const prior = recent.filter((w) => !w.excluded && Math.abs(daysBetween(w.local_date, date)) <= 14).sort((a, b) => b.local_date.localeCompare(a.local_date))[0];
  return prior ? Math.abs(newKg - prior.weight_kg) / prior.weight_kg > 0.05 : false;
}
