/** Deterministic progress analytics: smoothing, projections, streaks, adherence. */
import { addDaysIso, daysBetween } from "../dates";

export interface WeightPoint {
  date: string; // local date
  weight_kg: number;
}

/**
 * Exponentially-weighted moving average over daily weights (one value per day,
 * averaging multiple same-day weigh-ins). Gaps are bridged by carrying the trend.
 */
export function smoothWeights(points: WeightPoint[], alpha = 0.1): Array<WeightPoint & { trend: number }> {
  const byDay = new Map<string, number[]>();
  for (const p of points) {
    const arr = byDay.get(p.date) ?? [];
    arr.push(p.weight_kg);
    byDay.set(p.date, arr);
  }
  const days = [...byDay.keys()].sort();
  const out: Array<WeightPoint & { trend: number }> = [];
  let trend: number | null = null;
  let prevDay: string | null = null;
  for (const day of days) {
    const vals = byDay.get(day)!;
    const w = vals.reduce((a, b) => a + b, 0) / vals.length;
    if (trend === null) trend = w;
    else {
      // Apply the per-day decay for gap days so longer gaps weigh new data more.
      const gap = prevDay ? Math.max(1, daysBetween(prevDay, day)) : 1;
      const a = 1 - Math.pow(1 - alpha, gap);
      trend = trend + a * (w - trend);
    }
    out.push({ date: day, weight_kg: w, trend });
    prevDay = day;
  }
  return out;
}

/** Least-squares slope (kg/day) of the trend line over the last `windowDays`. */
export function trendSlope(smoothed: Array<{ date: string; trend: number }>, windowDays = 28): number | null {
  if (smoothed.length < 2) return null;
  const last = smoothed[smoothed.length - 1].date;
  const pts = smoothed.filter((p) => daysBetween(p.date, last) <= windowDays);
  if (pts.length < 4) return null;
  const xs = pts.map((p) => daysBetween(pts[0].date, p.date));
  const ys = pts.map((p) => p.trend);
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  if (den === 0) return null;
  return num / den;
}

export type Projection =
  | { status: "ok"; weeks: number; earliest: string; latest: string; ratePerWeek: number }
  | { status: "reached" | "insufficient" | "wrong_direction" | "flat" | "no_target" };

/** Goal projection with a range rather than a precise date. */
export function projectGoal(
  smoothed: Array<{ date: string; trend: number }>,
  targetKg: number | null,
): Projection {
  if (targetKg === null) return { status: "no_target" };
  if (smoothed.length < 6) return { status: "insufficient" };
  const span = daysBetween(smoothed[0].date, smoothed[smoothed.length - 1].date);
  if (span < 14) return { status: "insufficient" };
  const current = smoothed[smoothed.length - 1].trend;
  const remaining = targetKg - current;
  if (Math.abs(remaining) < 0.3) return { status: "reached" };
  const slope = trendSlope(smoothed);
  if (slope === null) return { status: "insufficient" };
  const perWeek = slope * 7;
  if (Math.abs(perWeek) < 0.05) return { status: "flat" };
  if (Math.sign(perWeek) !== Math.sign(remaining)) return { status: "wrong_direction" };
  const weeks = remaining / perWeek;
  if (weeks > 104) return { status: "flat" };
  const last = smoothed[smoothed.length - 1].date;
  return {
    status: "ok",
    weeks,
    earliest: addDaysIso(last, Math.round(weeks * 7 * 0.8)),
    latest: addDaysIso(last, Math.round(weeks * 7 * 1.3)),
    ratePerWeek: perWeek,
  };
}

/**
 * Logging streak: consecutive days with ≥1 food entry ending today, or ending
 * yesterday if nothing is logged yet today (today isn't over).
 */
export function loggingStreak(loggedDates: Set<string>, today: string): number {
  let d = loggedDates.has(today) ? today : addDaysIso(today, -1);
  let n = 0;
  while (loggedDates.has(d)) {
    n++;
    d = addDaysIso(d, -1);
  }
  return n;
}

export interface DayStat {
  date: string;
  logged: boolean;
  entries: number;
  calories: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  water_ml: number;
  target_calories: number | null;
  target_protein: number | null;
  completed: boolean;
}

export interface RangeSummary {
  days: number;
  loggedDays: number;
  avgCalories: number | null;
  avgProtein: number | null;
  avgCarbs: number | null;
  avgFat: number | null;
  avgWater: number | null;
  calorieAdherence: number | null; // share of logged days within ±10% of target
  proteinAdherence: number | null; // share of logged days reaching ≥90% of protein target
  proteinHitDays: number;
  totalCalories: number;
}

/** Averages only include days with logged food (missing days are not zeros). */
export function summarizeDays(days: DayStat[]): RangeSummary {
  const logged = days.filter((d) => d.logged);
  const avg = (f: (d: DayStat) => number | null) => {
    const vals = logged.map(f).filter((v): v is number => v !== null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  };
  const withCalTarget = logged.filter((d) => d.target_calories && d.calories !== null);
  const calHit = withCalTarget.filter((d) => Math.abs((d.calories! - d.target_calories!) / d.target_calories!) <= 0.1);
  const withProt = logged.filter((d) => d.target_protein && d.protein_g !== null);
  const protHit = withProt.filter((d) => d.protein_g! >= d.target_protein! * 0.9);
  const waterDays = days.filter((d) => d.water_ml > 0);
  return {
    days: days.length,
    loggedDays: logged.length,
    avgCalories: avg((d) => d.calories),
    avgProtein: avg((d) => d.protein_g),
    avgCarbs: avg((d) => d.carbs_g),
    avgFat: avg((d) => d.fat_g),
    avgWater: waterDays.length ? waterDays.reduce((s, d) => s + d.water_ml, 0) / waterDays.length : null,
    calorieAdherence: withCalTarget.length ? calHit.length / withCalTarget.length : null,
    proteinAdherence: withProt.length ? protHit.length / withProt.length : null,
    proteinHitDays: protHit.length,
    totalCalories: logged.reduce((s, d) => s + (d.calories ?? 0), 0),
  };
}

export interface AdaptiveRecommendation {
  currentCalories: number;
  proposedCalories: number;
  reason: string;
  periodStart: string;
  periodEnd: string;
}

/**
 * Conservative, deterministic adaptive target suggestion. Requires ≥21 days
 * of weight trend, ≥10 weigh-ins and ≥80% of days logged with food.
 * Adjustments are ±100–150 kcal and never below a safety floor.
 */
export function adaptiveRecommendation(args: {
  goal: string | null;
  currentCalories: number;
  smoothed: Array<{ date: string; trend: number }>;
  weighIns: number;
  days: DayStat[];
  rateKgPerWeek: number | null;
  sex: "male" | "female" | null;
}): AdaptiveRecommendation | null {
  const { goal, currentCalories, smoothed, weighIns, days } = args;
  if (!goal || !["lose", "gain_muscle", "maintain"].includes(goal)) return null;
  if (smoothed.length < 2 || weighIns < 10) return null;
  const span = daysBetween(smoothed[0].date, smoothed[smoothed.length - 1].date);
  if (span < 21) return null;
  const recent = days.slice(-28);
  const loggedShare = recent.filter((d) => d.logged).length / Math.max(recent.length, 1);
  if (recent.length < 21 || loggedShare < 0.8) return null;

  const slope = trendSlope(smoothed, 28);
  if (slope === null) return null;
  const perWeek = slope * 7;
  const floor = args.sex === "female" ? 1200 : 1500;
  const periodStart = recent[0].date;
  const periodEnd = recent[recent.length - 1].date;
  const fmtRate = (r: number) => `${Math.abs(r).toFixed(2)} kg/week`;

  if (goal === "gain_muscle" && perWeek < 0.05) {
    return {
      currentCalories,
      proposedCalories: currentCalories + 150,
      reason: `Your weight trend has been flat (${fmtRate(perWeek)}) over the last few weeks while you logged consistently. A modest increase may help you gain gradually.`,
      periodStart,
      periodEnd,
    };
  }
  if (goal === "lose" && perWeek > -0.1) {
    const proposed = Math.max(currentCalories - 100, floor);
    if (proposed >= currentCalories) return null;
    return {
      currentCalories,
      proposedCalories: proposed,
      reason: `Your weight trend has changed very little (${perWeek >= 0 ? "+" : "−"}${fmtRate(perWeek)}) over several weeks of consistent logging. A small reduction may help — or keep your target if you're happy with your progress.`,
      periodStart,
      periodEnd,
    };
  }
  if (goal === "lose" && perWeek < -1.0) {
    return {
      currentCalories,
      proposedCalories: currentCalories + 150,
      reason: `You're losing faster than 1 kg/week (${fmtRate(perWeek)}). A slightly higher target can make progress more sustainable.`,
      periodStart,
      periodEnd,
    };
  }
  if (goal === "maintain" && Math.abs(perWeek) > 0.25) {
    const delta = perWeek > 0 ? -100 : 100;
    return {
      currentCalories,
      proposedCalories: Math.max(currentCalories + delta, floor),
      reason: `Your weight has been trending ${perWeek > 0 ? "up" : "down"} (${fmtRate(perWeek)}) while your goal is to maintain.`,
      periodStart,
      periodEnd,
    };
  }
  return null;
}
