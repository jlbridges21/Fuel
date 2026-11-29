/**
 * Structured workout model. Every scheduled workout is a list of segments
 * (steps and nested repeats) with pace targets resolved per zone. Totals are
 * computed here and ONLY here, so the workout screen, weekly totals, exports and
 * the adaptive engine always agree.
 */
import type { PaceRange, Zone, ZonePaces } from "./performance";

export type StepKind = "warmup" | "work" | "recovery" | "cooldown" | "run" | "walk";

export interface Step {
  kind: StepKind;
  zone: Zone;
  distance_m?: number | null;
  duration_s?: number | null;
  label?: string;
  /** Recovery may be "jog" or "walk"/"stand" */
  note?: string;
}
export interface RepeatBlock {
  kind: "repeat";
  times: number;
  steps: Step[];
  label?: string;
}
export type Segment = Step | RepeatBlock;

export interface Targets {
  zones: ZonePaces;
  /** where the paces came from */
  basis: "performance" | "easy_pace" | "estimate";
  /** true when paces are only rough estimates for duration math (effort leads) */
  effortLed: boolean;
}

export const WORKOUT_TYPES = [
  "easy",
  "recovery",
  "long",
  "long_progressive",
  "long_fast_finish",
  "long_race_pace",
  "long_time",
  "steady",
  "tempo",
  "tempo_broken",
  "tempo_progressive",
  "threshold",
  "intervals",
  "intervals_time",
  "hills",
  "fartlek",
  "strides",
  "progression",
  "race_pace",
  "run_walk",
  "time_trial",
  "shakeout",
  "race",
  "strength",
  "mobility",
  "cross",
] as const;
export type WorkoutType = (typeof WORKOUT_TYPES)[number];

export type Category = "easy" | "recovery" | "long" | "tempo" | "intervals" | "race_pace" | "strength" | "mobility" | "rest" | "race" | "cross";

export const TYPE_INFO: Record<WorkoutType, { label: string; category: Category; kind: "run" | "strength" | "mobility" | "cross" | "race"; hard: boolean }> = {
  easy: { label: "Easy Run", category: "easy", kind: "run", hard: false },
  recovery: { label: "Recovery Run", category: "recovery", kind: "run", hard: false },
  long: { label: "Long Run", category: "long", kind: "run", hard: true },
  long_progressive: { label: "Progressive Long Run", category: "long", kind: "run", hard: true },
  long_fast_finish: { label: "Fast-Finish Long Run", category: "long", kind: "run", hard: true },
  long_race_pace: { label: "Race-Pace Long Run", category: "long", kind: "run", hard: true },
  long_time: { label: "Time-on-Feet Long Run", category: "long", kind: "run", hard: true },
  steady: { label: "Steady Run", category: "easy", kind: "run", hard: false },
  tempo: { label: "Tempo Run", category: "tempo", kind: "run", hard: true },
  tempo_broken: { label: "Broken Tempo", category: "tempo", kind: "run", hard: true },
  tempo_progressive: { label: "Progressive Tempo", category: "tempo", kind: "run", hard: true },
  threshold: { label: "Threshold Intervals", category: "tempo", kind: "run", hard: true },
  intervals: { label: "Intervals", category: "intervals", kind: "run", hard: true },
  intervals_time: { label: "Timed Intervals", category: "intervals", kind: "run", hard: true },
  hills: { label: "Hill Repeats", category: "intervals", kind: "run", hard: true },
  fartlek: { label: "Fartlek", category: "tempo", kind: "run", hard: true },
  strides: { label: "Easy Run + Strides", category: "easy", kind: "run", hard: false },
  progression: { label: "Progression Run", category: "tempo", kind: "run", hard: true },
  race_pace: { label: "Race-Pace Workout", category: "race_pace", kind: "run", hard: true },
  run_walk: { label: "Run/Walk", category: "easy", kind: "run", hard: false },
  time_trial: { label: "Time Trial", category: "intervals", kind: "run", hard: true },
  shakeout: { label: "Shakeout Run", category: "recovery", kind: "run", hard: false },
  race: { label: "Race Day", category: "race", kind: "race", hard: true },
  strength: { label: "Strength", category: "strength", kind: "strength", hard: false },
  mobility: { label: "Mobility", category: "mobility", kind: "mobility", hard: false },
  cross: { label: "Cross-Training", category: "cross", kind: "cross", hard: false },
};

export const isHardType = (t: string) => TYPE_INFO[t as WorkoutType]?.hard ?? false;
export const typeLabel = (t: string) => TYPE_INFO[t as WorkoutType]?.label ?? t;
export const categoryOf = (t: string): Category => TYPE_INFO[t as WorkoutType]?.category ?? "easy";

/** Fallback estimated pace for duration/distance math when a zone has no target. */
const FALLBACK_FACTOR: Partial<Record<Zone, number>> = { recovery: 1.1, easy: 1, long: 1.02, walk: 1.75, steady: 0.92, hill: 1.15 };

export function midPace(zone: Zone, targets: ZonePaces): number {
  const r: PaceRange | undefined = targets[zone];
  if (r) {
    const m = (r.min + r.max) / 2;
    return zone === "hill" ? m * 1.15 : m; // uphill reps cover less ground at the same effort
  }
  const easy = targets.easy ? (targets.easy.min + targets.easy.max) / 2 : 420;
  return easy * (FALLBACK_FACTOR[zone] ?? 0.85);
}

export interface Totals {
  /** total planned distance (known + estimated), km */
  distanceKm: number;
  /** part of the distance estimated from time-only steps, km */
  estimatedKm: number;
  /** estimated total duration, minutes */
  durationMin: number;
}

function stepTotals(s: Step, targets: ZonePaces): { known: number; est: number; sec: number } {
  const pace = midPace(s.zone, targets);
  if (s.distance_m && s.distance_m > 0) return { known: s.distance_m / 1000, est: 0, sec: (s.distance_m / 1000) * pace };
  if (s.duration_s && s.duration_s > 0) {
    // A standing rest covers no distance.
    if (s.note === "stand") return { known: 0, est: 0, sec: s.duration_s };
    return { known: 0, est: s.duration_s / pace, sec: s.duration_s };
  }
  return { known: 0, est: 0, sec: 0 };
}

export function computeTotals(structure: Segment[], targets: ZonePaces): Totals {
  let known = 0;
  let est = 0;
  let sec = 0;
  for (const seg of structure) {
    if (seg.kind === "repeat") {
      for (const st of seg.steps) {
        const t = stepTotals(st, targets);
        known += t.known * seg.times;
        est += t.est * seg.times;
        sec += t.sec * seg.times;
      }
    } else {
      const t = stepTotals(seg, targets);
      known += t.known;
      est += t.est;
      sec += t.sec;
    }
  }
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return { distanceKm: r2(known + est), estimatedKm: r2(est), durationMin: Math.round((sec / 60) * 10) / 10 };
}

/** Zones a workout uses (for showing only the relevant targets). */
export function zonesUsed(structure: Segment[]): Zone[] {
  const out = new Set<Zone>();
  for (const seg of structure) {
    if (seg.kind === "repeat") seg.steps.forEach((s) => out.add(s.zone));
    else out.add(seg.zone);
  }
  return [...out];
}

/** The defining (hardest) zone of a workout, used for the headline target. */
const ZONE_ORDER: Zone[] = ["walk", "recovery", "easy", "long", "steady", "marathon", "half", "tempo", "threshold", "tenk", "fivek", "race", "hill", "interval", "rep", "strides"];
export function mainZone(structure: Segment[], type?: string): Zone {
  if (type === "strides" || type === "run_walk") return "easy";
  const work: Zone[] = [];
  for (const seg of structure) {
    if (seg.kind === "repeat") seg.steps.filter((s) => s.kind === "work" || s.kind === "run").forEach((s) => work.push(s.zone));
    else if (seg.kind === "work" || seg.kind === "run") work.push(seg.zone);
  }
  const pool = work.length ? work : zonesUsed(structure);
  return pool.sort((a, b) => ZONE_ORDER.indexOf(b) - ZONE_ORDER.indexOf(a))[0] ?? "easy";
}

/** Scale all distances/durations in a structure (used by volume adjustments). */
export function scaleStructure(structure: Segment[], factor: number, opts: { keepReps?: boolean } = {}): Segment[] {
  const sc = (s: Step): Step => ({
    ...s,
    distance_m: s.distance_m ? Math.max(100, Math.round((s.distance_m * factor) / 100) * 100) : s.distance_m,
    duration_s: s.duration_s ? Math.max(30, Math.round((s.duration_s * factor) / 30) * 30) : s.duration_s,
  });
  return structure.map((seg) => {
    if (seg.kind !== "repeat") return seg.kind === "work" || seg.kind === "run" || seg.kind === "warmup" || seg.kind === "cooldown" ? sc(seg) : seg;
    if (opts.keepReps) return seg;
    // Fewer repeats rather than shorter reps keeps the session's intent.
    return { ...seg, times: Math.max(1, Math.round(seg.times * factor)) };
  });
}
