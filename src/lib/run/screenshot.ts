/**
 * Server-side normalisation and validation of AI-extracted workout screenshot
 * data. The model only transcribes what's visible; all unit conversion, time
 * parsing and consistency checks happen here, deterministically.
 */
import type { WorkoutScreenshot } from "../ai/schemas";
import { KM_PER_MI, parseDuration } from "./units";

export interface ExtractedWorkout {
  is_workout: boolean;
  activity_type: string;
  treadmill: boolean;
  date: string | null;
  distance_km: number | null;
  moving_s: number | null;
  elapsed_s: number | null;
  pace_s_per_km: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  calories: number | null;
  elevation_gain_m: number | null;
  splits: Array<{ kind: "split"; distance_m: number | null; duration_s: number | null; avg_hr: number | null }>;
  source_app: string | null;
  warnings: string[];
}

const toKm = (v: number | null, u: "mi" | "km" | "m" | null) => (v === null || !u ? null : u === "mi" ? v * KM_PER_MI : u === "m" ? v / 1000 : v);
const inRange = (v: number | null, lo: number, hi: number) => (v !== null && Number.isFinite(v) && v >= lo && v <= hi ? v : null);

export function normalizeScreenshot(x: WorkoutScreenshot, today: string): ExtractedWorkout {
  const warnings: string[] = [];
  const distance = inRange(toKm(x.distance_value, x.distance_unit), 0.05, 400);
  if (x.distance_value !== null && !x.distance_unit) warnings.push("The distance unit wasn't visible — please check the distance.");
  let moving = parseDuration(x.moving_time);
  let elapsed = parseDuration(x.elapsed_time);
  const single = parseDuration(x.time);
  if (!moving && !elapsed && single) moving = single;
  if (moving && elapsed && moving > elapsed) [moving, elapsed] = [elapsed, moving];
  let pace: number | null = null;
  const paceS = parseDuration(x.avg_pace);
  if (paceS && x.pace_unit) pace = x.pace_unit === "mi" ? paceS / KM_PER_MI : paceS;
  pace = inRange(pace, 100, 3000);
  // Cross-check pace against distance and time.
  if (distance && (moving ?? elapsed) && pace) {
    const calc = (moving ?? elapsed)! / distance;
    if (Math.abs(calc - pace) / pace > 0.08) warnings.push("Pace, distance and time don't quite agree — check the values.");
  }
  if (!pace && distance && (moving ?? elapsed)) pace = (moving ?? elapsed)! / distance;
  let date: string | null = null;
  if (x.date && /^\d{4}-\d{2}-\d{2}$/.test(x.date) && x.date <= today) date = x.date;
  else if (x.date) {
    const t = Date.parse(x.date);
    if (!Number.isNaN(t)) {
      const d = new Date(t).toISOString().slice(0, 10);
      if (d <= today && d > "2000-01-01") date = d;
    }
  }
  // Splits: keep visible rows only; drop exact duplicates seen across screenshots.
  const seen = new Set<string>();
  const splits: ExtractedWorkout["splits"] = [];
  for (const s of x.splits) {
    const km = toKm(s.distance_value, s.distance_unit);
    const dur = parseDuration(s.time);
    if (!km && !dur) continue;
    const key = `${splits.length}|${km}|${dur}`;
    if (seen.has(key)) continue;
    seen.add(key);
    splits.push({ kind: "split", distance_m: km ? Math.round(km * 1000) : null, duration_s: dur, avg_hr: inRange(s.avg_hr, 30, 240) });
  }
  const elev = x.elevation_value === null ? null : x.elevation_unit === "ft" ? x.elevation_value * 0.3048 : x.elevation_unit === "m" ? x.elevation_value : null;
  const treadmill = x.activity_type === "treadmill_running";
  return {
    is_workout: x.is_workout,
    activity_type: treadmill ? "running" : x.activity_type ?? "running",
    treadmill,
    date,
    distance_km: distance ? Math.round(distance * 1000) / 1000 : null,
    moving_s: moving,
    elapsed_s: elapsed,
    pace_s_per_km: pace ? Math.round(pace) : null,
    avg_hr: inRange(x.avg_hr, 30, 240),
    max_hr: inRange(x.max_hr, 30, 240),
    calories: inRange(x.calories, 0, 15000),
    elevation_gain_m: elev !== null ? Math.round(inRange(elev, 0, 20000) ?? 0) : null,
    splits,
    source_app: x.source_app,
    warnings,
  };
}
