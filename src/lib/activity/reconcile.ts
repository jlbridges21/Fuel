/**
 * Duplicate workout detection (deterministic). Compares a manual/planned entry
 * with an imported one (Garmin, Apple Health) and grades how likely they are
 * the same session. Never exact-match only: a 100-min manual run and a 102-min
 * imported run near the same time are the same workout.
 *
 *   high       — same activity and day, duration & distance within 10%, logged
 *                within 3 h of the session → counted once automatically (user notified)
 *   uncertain  — same activity and day, numbers within 35% (or nothing to compare)
 *                → counted once provisionally, user asked to confirm
 *   none       — clearly different sessions → both count
 * A planned workout is replaced by an imported one of the same activity that day.
 */
export type Confidence = "high" | "uncertain" | "none";

export interface ReconcileWorkout {
  id: string;
  activity: string;
  status: "planned" | "completed" | "cancelled";
  source: "manual" | "apple_health" | "garmin" | "strava";
  local_date: string;
  logged_at: string;
  duration_min: number | null;
  distance_km: number | null;
  calories?: number | null;
  excluded?: boolean;
  matched_entry_id?: string | null;
}

const rel = (a: number | null, b: number | null) => (a && b && a > 0 && b > 0 ? Math.abs(a - b) / Math.max(a, b) : null);

/** Minutes between the manual entry's time and the imported session window [start, end]. */
function minutesFromSession(manual: ReconcileWorkout, imported: ReconcileWorkout): number {
  const m = new Date(manual.logged_at).getTime();
  const s = new Date(imported.logged_at).getTime();
  const e = s + (imported.duration_min ?? 0) * 60_000;
  if (Number.isNaN(m) || Number.isNaN(s)) return Infinity;
  if (m >= s && m <= e) return 0;
  return Math.min(Math.abs(m - s), Math.abs(m - e)) / 60_000;
}

const sameKind = (a: string, b: string) => a === b || a === "other" || b === "other";

export function duplicateConfidence(manual: ReconcileWorkout, imported: ReconcileWorkout): { confidence: Confidence; score: number } {
  if (manual.local_date !== imported.local_date || !sameKind(manual.activity, imported.activity)) return { confidence: "none", score: 0 };
  if (manual.status === "planned") return { confidence: manual.activity === imported.activity ? "high" : "uncertain", score: 0.9 };
  const diffs = [rel(manual.duration_min, imported.duration_min), rel(manual.distance_km, imported.distance_km)].filter((x): x is number => x !== null);
  const gap = minutesFromSession(manual, imported);
  const worst = diffs.length ? Math.max(...diffs) : null;
  const score = 1 - (worst ?? 0.3) - Math.min(gap, 720) / 2000;
  if (worst !== null && worst > 0.35) return { confidence: "none", score };
  if (manual.activity === imported.activity && worst !== null && worst <= 0.1 && gap <= 180) return { confidence: "high", score };
  return { confidence: "uncertain", score };
}

/**
 * Pair manual/planned entries with imported workouts for one day. Each record
 * is used at most once; best matches first. `decided` holds pairs the user (or
 * an earlier run) already settled — they're never proposed again.
 */
export function findDuplicatePairs(
  workouts: ReconcileWorkout[],
  decided: Array<{ manual_id: string; imported_id: string }>,
  primary: "manual" | "apple_health" | "garmin" | "strava",
): Array<{ manual: ReconcileWorkout; imported: ReconcileWorkout; confidence: Exclude<Confidence, "none"> }> {
  const settled = new Set(decided.flatMap((d) => [d.manual_id, d.imported_id]));
  const manual = workouts.filter((w) => w.source === "manual" && w.status !== "cancelled" && !w.excluded && !w.matched_entry_id && !settled.has(w.id));
  const imported = workouts.filter((w) => w.source !== "manual" && w.status === "completed" && !w.excluded && !settled.has(w.id) && !workouts.some((m) => m.matched_entry_id === w.id));
  // Prefer the primary source's copy when both Garmin and Apple Health have the session.
  const rank = (w: ReconcileWorkout) => (primary !== "manual" && w.source === primary ? 0.05 : 0);
  const cands = manual
    .flatMap((m) => imported.map((i) => ({ m, i, ...duplicateConfidence(m, i) })))
    .filter((c) => c.confidence !== "none")
    .sort((a, b) => (a.confidence === b.confidence ? b.score + rank(b.i) - (a.score + rank(a.i)) : a.confidence === "high" ? -1 : 1));
  const used = new Set<string>();
  const out: Array<{ manual: ReconcileWorkout; imported: ReconcileWorkout; confidence: "high" | "uncertain" }> = [];
  for (const c of cands) {
    if (used.has(c.m.id) || used.has(c.i.id)) continue;
    used.add(c.m.id);
    used.add(c.i.id);
    out.push({ manual: c.m, imported: c.i, confidence: c.confidence as "high" | "uncertain" });
  }
  return out;
}
