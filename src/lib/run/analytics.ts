/**
 * Deterministic analytics: matching imported activity to scheduled workouts,
 * training load, mileage, pace trends, adherence and personal records.
 * No AI; every number here is computed from stored data.
 */
import { addDays, differenceInCalendarDays, format, parseISO, startOfWeek } from "date-fns";
import { isHardType } from "./workout-model";

const iso = (d: Date) => format(d, "yyyy-MM-dd");
const monday = (date: string) => iso(startOfWeek(parseISO(date), { weekStartsOn: 1 }));
const dd = (a: string, b: string) => differenceInCalendarDays(parseISO(b), parseISO(a));

// ---------------------------------------------------------------------------------------- matching

export interface MatchActivity {
  id: string;
  activity: string;
  local_date: string;
  distance_km: number | null;
  duration_min: number | null;
}
export interface MatchWorkout {
  id: string;
  scheduled_date: string;
  kind: string;
  planned_distance_km: number | null;
  planned_duration_min: number | null;
}

const rel = (a: number | null, b: number | null) => (a && b && a > 0 && b > 0 ? Math.abs(a - b) / Math.max(a, b) : null);

/**
 * How confidently an imported activity is the scheduled workout. Same day and
 * activity type are required; distance/duration must broadly agree. Similar
 * distance alone is never enough — the day must match.
 */
export function matchConfidence(w: MatchWorkout, a: MatchActivity): "high" | "uncertain" | "none" {
  if (!(w.kind === "run" || w.kind === "race") || a.activity !== "running") return "none";
  const days = Math.abs(dd(w.scheduled_date, a.local_date));
  if (days > 1) return "none";
  const diffs = [rel(w.planned_distance_km, a.distance_km), rel(w.planned_duration_min, a.duration_min)].filter((x): x is number => x !== null);
  const best = diffs.length ? Math.min(...diffs) : null;
  if (best !== null && best > 0.6) return "none";
  if (days === 0 && best !== null && best <= 0.3) return "high";
  return "uncertain";
}

/** Pair activities with workouts (each used once, highest confidence first). */
export function pairActivities(workouts: MatchWorkout[], activities: MatchActivity[]) {
  const cands = workouts.flatMap((w) => activities.map((a) => ({ w, a, c: matchConfidence(w, a), diff: Math.abs(dd(w.scheduled_date, a.local_date)) + (rel(w.planned_distance_km, a.distance_km) ?? 0.5) }))).filter((x) => x.c !== "none").sort((x, y) => (x.c === y.c ? x.diff - y.diff : x.c === "high" ? -1 : 1));
  const usedW = new Set<string>();
  const usedA = new Set<string>();
  const out: Array<{ workout: MatchWorkout; activity: MatchActivity; confidence: "high" | "uncertain" }> = [];
  for (const x of cands) {
    if (usedW.has(x.w.id) || usedA.has(x.a.id)) continue;
    usedW.add(x.w.id);
    usedA.add(x.a.id);
    out.push({ workout: x.w, activity: x.a, confidence: x.c as "high" | "uncertain" });
  }
  return out;
}

// ---------------------------------------------------------------------------------------- results & load

export interface ResultRow {
  id: string;
  local_date: string;
  activity_type: string;
  completion: string;
  distance_km: number | null;
  moving_s: number | null;
  elapsed_s?: number | null;
  avg_hr?: number | null;
  source?: string;
  workout_type?: string | null;
  rpe?: number | null;
  difficulty?: number | null;
  treadmill?: boolean;
}

/** Session RPE load (Foster): minutes × RPE. Only when RPE was actually reported. */
export function sessionLoad(r: Pick<ResultRow, "moving_s" | "elapsed_s" | "rpe">): number | null {
  const s = r.moving_s ?? r.elapsed_s ?? null;
  if (!s || !r.rpe) return null;
  return Math.round((s / 60) * r.rpe);
}

/** Distance-weighted average pace (total time ÷ total distance), never an average of paces. */
export function weightedPace(rows: Array<Pick<ResultRow, "distance_km" | "moving_s">>): number | null {
  let d = 0;
  let t = 0;
  for (const r of rows) {
    if (!r.distance_km || !r.moving_s || r.distance_km <= 0) continue;
    d += r.distance_km;
    t += r.moving_s;
  }
  return d > 0 ? t / d : null;
}

export interface LoadSummary {
  acuteKm: number;
  chronicKm: number;
  ratio: number | null;
  acuteLoad: number | null;
  chronicLoad: number | null;
  loadCoverage: number;
  hardSessions7: number;
  flags: string[];
}

/**
 * 7-day vs 28-day (weekly average) comparison. Presented as a trend indicator
 * only — it isn't a validated injury predictor and never drives changes alone.
 */
export function trainingLoad(results: ResultRow[], today: string): LoadSummary {
  const runs = results.filter((r) => r.activity_type === "running");
  const inDays = (r: ResultRow, n: number) => dd(r.local_date, today) >= 0 && dd(r.local_date, today) < n;
  const acute = runs.filter((r) => inDays(r, 7));
  const chronic = runs.filter((r) => inDays(r, 28));
  const acuteKm = acute.reduce((s, r) => s + (r.distance_km ?? 0), 0);
  const chronicKm = chronic.reduce((s, r) => s + (r.distance_km ?? 0), 0) / 4;
  const all7 = results.filter((r) => inDays(r, 7));
  const all28 = results.filter((r) => inDays(r, 28));
  const loads7 = all7.map(sessionLoad);
  const loads28 = all28.map(sessionLoad);
  const covered = loads28.filter((x) => x !== null).length;
  const acuteLoad = loads7.some((x) => x !== null) ? loads7.reduce<number>((s, x) => s + (x ?? 0), 0) : null;
  const chronicLoad = covered ? loads28.reduce<number>((s, x) => s + (x ?? 0), 0) / 4 : null;
  const ratio = chronicKm >= 5 ? Math.round((acuteKm / chronicKm) * 100) / 100 : null;
  const flags: string[] = [];
  if (ratio !== null && ratio > 1.4) flags.push("This week's running is well above your recent average.");
  if (ratio !== null && ratio < 0.6 && chronicKm > 10) flags.push("Running volume dropped this week compared with recent weeks.");
  const hard = acute.filter((r) => (r.workout_type && isHardType(r.workout_type)) || (r.rpe ?? 0) >= 7).length;
  if (hard >= 4) flags.push("Several demanding sessions in the last 7 days — make sure easy days stay easy.");
  return { acuteKm: r1(acuteKm), chronicKm: r1(chronicKm), ratio, acuteLoad, chronicLoad: chronicLoad === null ? null : Math.round(chronicLoad), loadCoverage: all28.length ? covered / all28.length : 0, hardSessions7: hard, flags };
}
const r1 = (v: number) => Math.round(v * 10) / 10;

// ---------------------------------------------------------------------------------------- weekly mileage & adherence

export interface PlannedRow {
  id: string;
  scheduled_date: string;
  kind: string;
  type: string;
  status: string;
  planned_distance_km: number | null;
}

export interface WeekStat {
  week: string;
  plannedKm: number | null;
  completedKm: number;
  runs: number;
  longestKm: number;
  /** "none" = no data at all for the week (not a confirmed zero) */
  data: "complete" | "partial" | "none";
}

export function weeklySeries(results: ResultRow[], planned: PlannedRow[], start: string, end: string): WeekStat[] {
  const out: WeekStat[] = [];
  for (let w = monday(start); w <= end; w = iso(addDays(parseISO(w), 7))) {
    const wEnd = iso(addDays(parseISO(w), 6));
    const rs = results.filter((r) => r.activity_type === "running" && r.local_date >= w && r.local_date <= wEnd);
    const ps = planned.filter((p) => (p.kind === "run" || p.kind === "race") && p.status !== "cancelled" && p.scheduled_date >= w && p.scheduled_date <= wEnd);
    const completedKm = rs.reduce((s, r) => s + (r.distance_km ?? 0), 0);
    const missingDistance = rs.some((r) => r.distance_km === null);
    out.push({
      week: w,
      plannedKm: ps.length ? r1(ps.reduce((s, p) => s + (p.planned_distance_km ?? 0), 0)) : null,
      completedKm: r1(completedKm),
      runs: rs.length,
      longestKm: r1(Math.max(0, ...rs.map((r) => r.distance_km ?? 0))),
      data: rs.length === 0 && ps.length === 0 ? "none" : missingDistance ? "partial" : "complete",
    });
  }
  return out;
}

export interface Adherence {
  scheduled: number;
  completed: number;
  partial: number;
  skipped: number;
  missed: number;
  moved: number;
  plannedKm: number;
  completedKm: number;
  rate: number | null;
}

/**
 * Adherence against the CURRENT plan. Cancelled sessions (removed by an
 * approved adjustment, illness, vacation) don't count against the runner, and
 * running more than prescribed isn't rewarded (completed distance is capped per session).
 */
export function adherence(planned: Array<PlannedRow & { moved_from?: string | null }>, resultsByWorkout: Map<string, { distance_km: number | null }>, today: string): Adherence {
  const past = planned.filter((p) => (p.kind === "run" || p.kind === "race") && p.scheduled_date <= today && p.status !== "cancelled");
  const a: Adherence = { scheduled: past.length, completed: 0, partial: 0, skipped: 0, missed: 0, moved: 0, plannedKm: 0, completedKm: 0, rate: null };
  for (const p of past) {
    a.plannedKm += p.planned_distance_km ?? 0;
    if (p.moved_from) a.moved++;
    if (p.status === "completed") a.completed++;
    else if (p.status === "partial") a.partial++;
    else if (p.status === "skipped") a.skipped++;
    else if (p.status === "missed") a.missed++;
    const r = resultsByWorkout.get(p.id);
    if (r?.distance_km) a.completedKm += Math.min(r.distance_km, (p.planned_distance_km ?? r.distance_km) * 1.1);
  }
  const done = a.completed + a.partial * 0.5;
  const denom = past.filter((p) => p.scheduled_date < today || p.status !== "scheduled").length;
  a.rate = denom ? Math.round((done / denom) * 100) / 100 : null;
  a.plannedKm = r1(a.plannedKm);
  a.completedKm = r1(a.completedKm);
  return a;
}

/** Easy-run pace trend: only comparable easy efforts (easy/recovery/long types or RPE ≤ 4), excluding treadmill. */
export function easyPaceTrend(results: ResultRow[]): Array<{ date: string; pace: number; hr: number | null; rpe: number | null }> {
  return results
    .filter((r) => r.activity_type === "running" && !r.treadmill && r.distance_km && r.moving_s && r.distance_km >= 3 && (["easy", "recovery", "long", "strides"].includes(r.workout_type ?? "") || (r.rpe !== null && r.rpe !== undefined && r.rpe <= 4)))
    .map((r) => ({ date: r.local_date, pace: r.moving_s! / r.distance_km!, hr: r.avg_hr ?? null, rpe: r.rpe ?? null }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Compare the first and last third of comparable easy runs; only reported with enough data. */
export function aerobicTrend(points: ReturnType<typeof easyPaceTrend>): { paceChange: number; hrChange: number | null; n: number } | null {
  if (points.length < 6) return null;
  const k = Math.floor(points.length / 3);
  const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const first = points.slice(0, k);
  const last = points.slice(-k);
  const hrF = first.filter((p) => p.hr).map((p) => p.hr!);
  const hrL = last.filter((p) => p.hr).map((p) => p.hr!);
  return { paceChange: Math.round(avg(last.map((p) => p.pace)) - avg(first.map((p) => p.pace))), hrChange: hrF.length >= 2 && hrL.length >= 2 ? Math.round(avg(hrL) - avg(hrF)) : null, n: points.length };
}

// ---------------------------------------------------------------------------------------- personal records

export const RECORD_DISTANCES = [
  { key: "mile", label: "1 Mile", km: 1.609344 },
  { key: "5k", label: "5K", km: 5 },
  { key: "10k", label: "10K", km: 10 },
  { key: "10mi", label: "10 Miles", km: 16.09344 },
  { key: "half", label: "Half Marathon", km: 21.0975 },
  { key: "marathon", label: "Marathon", km: 42.195 },
] as const;

export interface SplitRow {
  kind: string;
  distance_m: number | null;
  duration_s: number | null;
  position: number;
}

/**
 * Qualifying record efforts from one result:
 *  - whole activity: distance within −1%/+3% of the standard distance → its time
 *    (never scaled down; a slightly long course still uses the full time);
 *  - from consecutive 1 km / 1 mile splits: fastest contiguous block that covers
 *    exactly the distance. An overall average pace is never used to infer a shorter record.
 */
export function recordEfforts(r: Pick<ResultRow, "distance_km" | "moving_s" | "elapsed_s" | "treadmill">, splits: SplitRow[] = []): Array<{ key: string; seconds: number; method: "full" | "splits" }> {
  const out: Array<{ key: string; seconds: number; method: "full" | "splits" }> = [];
  if (r.treadmill) return out;
  const time = r.elapsed_s ?? r.moving_s;
  for (const d of RECORD_DISTANCES) {
    if (r.distance_km && time && r.distance_km >= d.km * 0.99 && r.distance_km <= d.km * 1.03) out.push({ key: d.key, seconds: time, method: "full" });
  }
  const ordered = splits.filter((s) => s.kind === "split" && s.distance_m && s.duration_s).sort((a, b) => a.position - b.position);
  for (const unit of [1000, 1609.344]) {
    const seq = ordered.filter((s) => Math.abs((s.distance_m ?? 0) - unit) / unit < 0.02);
    if (seq.length !== ordered.length || seq.length < 2) continue; // only uniform splits
    for (const d of RECORD_DISTANCES) {
      const n = Math.round((d.km * 1000) / unit);
      if (Math.abs(n * unit - d.km * 1000) > unit * 0.02 || n > seq.length || n < 1) continue;
      let best = Infinity;
      for (let i = 0; i + n <= seq.length; i++) best = Math.min(best, seq.slice(i, i + n).reduce((s, x) => s + (x.duration_s ?? 0), 0));
      if (best < Infinity && !out.some((o) => o.key === d.key && o.seconds <= best)) {
        const idx = out.findIndex((o) => o.key === d.key);
        if (idx >= 0) out.splice(idx, 1);
        out.push({ key: d.key, seconds: Math.round(best), method: "splits" });
      }
    }
  }
  return out;
}

/** Interval analysis vs. prescription: consistency, completion, average pace. */
export function intervalAnalysis(reps: Array<{ distance_m: number | null; duration_s: number | null; completed: boolean }>, target?: { min: number; max: number } | null, prescribedReps?: number) {
  const done = reps.filter((r) => r.completed && r.distance_m && r.duration_s);
  if (!done.length) return null;
  const paces = done.map((r) => r.duration_s! / (r.distance_m! / 1000));
  const avg = weightedPace(done.map((r) => ({ distance_km: r.distance_m! / 1000, moving_s: r.duration_s! })))!;
  const mean = paces.reduce((s, p) => s + p, 0) / paces.length;
  const sd = Math.sqrt(paces.reduce((s, p) => s + (p - mean) ** 2, 0) / paces.length);
  const inRange = target ? paces.filter((p) => p >= target.min * 0.98 && p <= target.max * 1.02).length : null;
  const faster = target ? paces.filter((p) => p < target.min * 0.97).length : null;
  return {
    completed: done.length,
    prescribed: prescribedReps ?? null,
    completion: prescribedReps ? Math.round((done.length / prescribedReps) * 100) : null,
    avgPace: Math.round(avg),
    variation: Math.round(sd),
    consistency: sd <= 3 ? "very consistent" : sd <= 6 ? "consistent" : "variable",
    inRange,
    tooFast: faster,
  };
}
