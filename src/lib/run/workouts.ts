/**
 * Workout builders (deterministic). Each returns a structured workout sized to
 * a distance budget. Session volumes for quality work are capped by ability
 * so harder sessions stay a modest share of weekly volume.
 */
import type { Zone } from "./performance";
import type { RepeatBlock, Segment, Step, WorkoutType } from "./workout-model";

export type Ability = "new" | "developing" | "recreational" | "intermediate" | "advanced" | "competitive";
export const ABILITIES: Ability[] = ["new", "developing", "recreational", "intermediate", "advanced", "competitive"];
export const rank = (a: Ability) => ABILITIES.indexOf(a);

export interface Built {
  type: WorkoutType;
  title: string;
  structure: Segment[];
  difficulty: 1 | 2 | 3 | 4 | 5;
}

const km = (v: number) => Math.max(0.5, Math.round(v * 10) / 10);
const m = (k: number) => Math.round(k * 1000);
const step = (kind: Step["kind"], zone: Zone, o: { km?: number; s?: number; label?: string; note?: string } = {}): Step => ({
  kind,
  zone,
  ...(o.km !== undefined ? { distance_m: m(km(o.km)) } : {}),
  ...(o.s !== undefined ? { duration_s: Math.round(o.s) } : {}),
  ...(o.label ? { label: o.label } : {}),
  ...(o.note ? { note: o.note } : {}),
});
const rep = (times: number, steps: Step[], label?: string): RepeatBlock => ({ kind: "repeat", times: Math.max(1, Math.round(times)), steps, ...(label ? { label } : {}) });
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Warm-up + cool-down around a main set, filling the remaining budget (each 1.5–3.5 km). */
function wrap(main: Segment[], mainKm: number, budgetKm: number, wuZone: Zone = "easy"): Segment[] {
  const rest = Math.max(3, budgetKm - mainKm);
  const wu = clamp(rest * 0.55, 1.5, 3.5);
  const cd = clamp(rest - wu, 1.2, 3.5);
  return [step("warmup", wuZone, { km: wu, label: "Warm-up", note: "Easy running, then a few dynamic drills" }), ...main, step("cooldown", "easy", { km: cd, label: "Cool-down" })];
}

export function easy(budgetKm: number, opts: { timeMin?: number } = {}): Built {
  if (opts.timeMin) return { type: "easy", title: "Easy Run", structure: [step("run", "easy", { s: opts.timeMin * 60 })], difficulty: 2 };
  return { type: "easy", title: "Easy Run", structure: [step("run", "easy", { km: budgetKm })], difficulty: 2 };
}

export function recovery(budgetKm: number): Built {
  return { type: "recovery", title: "Recovery Run", structure: [step("run", "recovery", { km: budgetKm })], difficulty: 1 };
}

export function strides(budgetKm: number, n = 6): Built {
  const base = Math.max(2, budgetKm - 0.6);
  return {
    type: "strides",
    title: `Easy Run + ${n} Strides`,
    structure: [step("run", "easy", { km: base }), rep(n, [step("work", "strides", { s: 20, label: "Stride" }), step("recovery", "walk", { s: 60, label: "Walk back", note: "walk" })], "Strides")],
    difficulty: 2,
  };
}

export function steady(budgetKm: number): Built {
  const wu = clamp(budgetKm * 0.25, 1.5, 3);
  return { type: "steady", title: "Steady Run", structure: [step("warmup", "easy", { km: wu, label: "Easy start" }), step("work", "steady", { km: budgetKm - wu })], difficulty: 3 };
}

export type LongVariant = "long" | "long_progressive" | "long_fast_finish" | "long_race_pace" | "long_time";

export function longRun(budgetKm: number, variant: LongVariant = "long", opts: { raceZone?: Zone; durationMin?: number; ability?: Ability } = {}): Built {
  const diff: Built["difficulty"] = budgetKm >= 25 || variant !== "long" ? 4 : 3;
  if (variant === "long_time" && opts.durationMin) {
    return { type: "long_time", title: `Long Run · ${Math.round(opts.durationMin)} min`, structure: [step("run", "long", { s: opts.durationMin * 60, note: "Time on feet — walk steep climbs if needed" })], difficulty: diff };
  }
  if (variant === "long_progressive") {
    const a = budgetKm * 0.65;
    return { type: variant, title: "Progressive Long Run", structure: [step("run", "long", { km: a }), step("work", "steady", { km: budgetKm - a, label: "Steady finish" })], difficulty: diff };
  }
  if (variant === "long_fast_finish") {
    const fast = clamp(budgetKm * 0.15, 1.5, 5);
    const zone = opts.raceZone ?? "marathon";
    return { type: variant, title: "Fast-Finish Long Run", structure: [step("run", "long", { km: budgetKm - fast }), step("work", zone, { km: fast, label: "Fast finish" })], difficulty: diff };
  }
  if (variant === "long_race_pace") {
    const zone = opts.raceZone ?? "marathon";
    const block = zone === "marathon" ? clamp(budgetKm * 0.18, 3, 6) : clamp(budgetKm * 0.15, 2, 4);
    const n = budgetKm >= 24 ? 3 : 2;
    const between = 1;
    const work = n * block + (n - 1) * between;
    const easyKm = Math.max(3, budgetKm - work);
    const lead = easyKm * 0.6;
    return {
      type: variant,
      title: `Long Run with ${n} × ${km(block)} km at race pace`,
      structure: [step("run", "long", { km: lead }), rep(n, [step("work", zone, { km: block, label: "Race pace" }), step("recovery", "easy", { km: between, label: "Easy" })], "Race-pace blocks"), step("cooldown", "long", { km: Math.max(1, easyKm - lead - between) })],
      difficulty: 4,
    };
  }
  return { type: "long", title: "Long Run", structure: [step("run", "long", { km: budgetKm })], difficulty: diff };
}

/** Main-set volume (km at quality pace) by ability, scaled by phase. */
function qualityKm(ability: Ability, kind: "threshold" | "interval" | "race", phaseScale = 1): number {
  const base: Record<string, number[]> = {
    threshold: [0, 3, 4, 5.5, 7, 9],
    interval: [0, 2.4, 3.2, 4.8, 6, 8],
    race: [0, 3, 4, 6, 9, 12],
  };
  return base[kind][rank(ability)] * phaseScale;
}

export function tempo(budgetKm: number, ability: Ability, phaseScale = 1, variant: "tempo" | "tempo_broken" | "tempo_progressive" = "tempo"): Built {
  const work = clamp(qualityKm(ability, "threshold", phaseScale), 2, 10);
  if (variant === "tempo_broken") {
    const n = work >= 6 ? 3 : 2;
    const each = km(work / n);
    return { type: variant, title: `Broken Tempo · ${n} × ${each} km`, structure: wrap([rep(n, [step("work", "tempo", { km: each }), step("recovery", "recovery", { s: 120, label: "Easy jog" })])], n * each + (n - 1) * 0.3, budgetKm), difficulty: 4 };
  }
  if (variant === "tempo_progressive") {
    const t = km(work / 3);
    return { type: variant, title: "Progressive Tempo", structure: wrap([step("work", "steady", { km: t, label: "Steady" }), step("work", "tempo", { km: t, label: "Tempo" }), step("work", "threshold", { km: t, label: "Threshold" })], 3 * t, budgetKm), difficulty: 4 };
  }
  const w = km(work);
  return { type: "tempo", title: `Tempo · ${w} km`, structure: wrap([step("work", "tempo", { km: w, label: "Tempo" })], w, budgetKm), difficulty: 4 };
}

export function threshold(budgetKm: number, ability: Ability, phaseScale = 1): Built {
  const work = clamp(qualityKm(ability, "threshold", phaseScale) * 1.15, 3, 12);
  const repKm = work >= 8 ? 2 : work >= 5 ? 1.6 : 1;
  const n = Math.max(3, Math.round(work / repKm));
  return {
    type: "threshold",
    title: `Threshold · ${n} × ${repKm >= 1 && repKm % 1 === 0 ? `${repKm} km` : `${Math.round(repKm * 1000)} m`}`,
    structure: wrap([rep(n, [step("work", "threshold", { km: repKm }), step("recovery", "recovery", { s: 75, label: "Easy jog" })], "Main set")], n * repKm + n * 0.2, budgetKm),
    difficulty: 4,
  };
}

/** VO2-type intervals; rep length depends on the event focus. */
export function intervals(budgetKm: number, ability: Ability, focusKm: number, phaseScale = 1): Built {
  const work = clamp(qualityKm(ability, "interval", phaseScale), 2, 9);
  const repM = focusKm <= 5 ? (ability === "developing" ? 400 : 800) : focusKm <= 10 ? 1000 : 1200;
  const n = clamp(Math.round((work * 1000) / repM), 3, focusKm <= 5 ? 12 : 8);
  const zone: Zone = focusKm <= 5 ? "fivek" : "interval";
  const recS = Math.round((repM / 1000) * 150); // ~2:30 per km of rep, jogged
  return {
    type: "intervals",
    title: `Intervals · ${n} × ${repM} m`,
    structure: wrap([rep(n, [step("work", zone, { km: repM / 1000 }), step("recovery", "recovery", { s: clamp(recS, 60, 180), label: "Easy jog" })], "Main set")], (n * repM) / 1000 + n * 0.25, budgetKm),
    difficulty: 5,
  };
}

export function timedIntervals(budgetKm: number, ability: Ability): Built {
  const n = [0, 4, 5, 6, 6, 8][rank(ability)];
  const secs = rank(ability) >= 3 ? 180 : 120;
  return {
    type: "intervals_time",
    title: `Timed Intervals · ${n} × ${secs / 60} min`,
    structure: wrap([rep(n, [step("work", "interval", { s: secs }), step("recovery", "recovery", { s: secs * 0.75, label: "Easy jog" })], "Main set")], n * 0.9, budgetKm),
    difficulty: 4,
  };
}

export function hills(budgetKm: number, ability: Ability): Built {
  const n = [0, 5, 6, 8, 10, 10][rank(ability)];
  const secs = rank(ability) >= 3 ? 75 : 60;
  return {
    type: "hills",
    title: `Hill Repeats · ${n} × ${secs} s`,
    structure: wrap([rep(n, [step("work", "hill", { s: secs, label: "Uphill", note: "Strong effort uphill — judge by effort, not pace" }), step("recovery", "recovery", { s: secs * 1.5, label: "Jog or walk down" })], "Main set")], n * 0.5, budgetKm),
    difficulty: 4,
  };
}

export function fartlek(budgetKm: number, ability: Ability): Built {
  const n = [6, 6, 8, 8, 10, 10][rank(ability)];
  const on = rank(ability) <= 1 ? 60 : 90;
  return {
    type: "fartlek",
    title: `Fartlek · ${n} × ${on} s`,
    structure: wrap([rep(n, [step("work", rank(ability) <= 1 ? "steady" : "tenk", { s: on, label: "Faster" }), step("recovery", "easy", { s: 90, label: "Easy" })], "Play with pace")], (n * (on + 90)) / 360, budgetKm),
    difficulty: 3,
  };
}

export function progression(budgetKm: number): Built {
  const t = budgetKm / 3;
  return { type: "progression", title: "Progression Run", structure: [step("run", "easy", { km: t, label: "Easy" }), step("run", "steady", { km: t, label: "Steady" }), step("work", "tempo", { km: budgetKm - 2 * t, label: "Strong" })], difficulty: 3 };
}

/** Event-specific race-pace session. */
export function racePace(budgetKm: number, ability: Ability, raceKm: number, zone: Zone, phaseScale = 1): Built {
  const work = clamp(qualityKm(ability, "race", phaseScale), 2.5, raceKm >= 40 ? 16 : 10);
  let repKm: number;
  if (raceKm >= 40) repKm = work >= 10 ? 5 : 3;
  else if (raceKm >= 15) repKm = work >= 6 ? 3 : 2;
  else if (raceKm >= 8) repKm = 2;
  else if (raceKm >= 4) repKm = 1;
  else repKm = 0.4;
  const n = clamp(Math.round(work / repKm), 2, raceKm < 4 ? 10 : 6);
  const recS = raceKm >= 15 ? 120 : raceKm >= 4 ? 90 : 120;
  const label = repKm < 1 ? `${Math.round(repKm * 1000)} m` : `${repKm} km`;
  return {
    type: "race_pace",
    title: `Race Pace · ${n} × ${label}`,
    structure: wrap([rep(n, [step("work", zone, { km: repKm, label: "Race pace" }), step("recovery", "recovery", { s: recS, label: "Easy jog" })], "Main set")], n * repKm + n * 0.25, budgetKm),
    difficulty: 4,
  };
}

/** Run/walk stage: n × (run, walk), with brisk walking warm-up and cool-down. Time based. */
export function runWalk(runS: number, walkS: number, reps: number, title?: string): Built {
  if (walkS <= 0) {
    return { type: "run_walk", title: title ?? `Continuous Run · ${Math.round((runS * reps) / 60)} min`, structure: [step("warmup", "walk", { s: 300, label: "Brisk walk" }), step("run", "easy", { s: runS * reps, label: "Easy running" }), step("cooldown", "walk", { s: 300, label: "Walk" })], difficulty: 2 };
  }
  return {
    type: "run_walk",
    title: title ?? `Run/Walk · ${reps} × (${fmtS(runS)} run / ${fmtS(walkS)} walk)`,
    structure: [step("warmup", "walk", { s: 300, label: "Brisk walk" }), rep(reps, [step("run", "easy", { s: runS, label: "Run" }), step("recovery", "walk", { s: walkS, label: "Walk", note: "walk" })], "Run/walk"), step("cooldown", "walk", { s: 300, label: "Walk" })],
    difficulty: runS >= 180 ? 2 : 1,
  };
}
const fmtS = (s: number) => (s % 60 === 0 ? `${s / 60} min` : s > 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} min` : `${s} s`);

export function timeTrial(distanceKm: number): Built {
  const label = distanceKm >= 4.9 ? "5K" : distanceKm >= 2.9 ? "3K" : "1 Mile";
  return {
    type: "time_trial",
    title: `${label} Time Trial`,
    structure: [step("warmup", "easy", { km: 2.5, label: "Warm-up", note: "Include 4 short strides" }), { kind: "work", zone: "race", distance_m: Math.round(distanceKm * 1000), label: "Time trial", note: "Even, honest effort — start controlled" }, step("cooldown", "easy", { km: 1.5, label: "Cool-down" })],
    difficulty: 5,
  };
}

export function shakeout(): Built {
  return { type: "shakeout", title: "Shakeout Run", structure: [step("run", "easy", { s: 15 * 60 }), rep(3, [step("work", "strides", { s: 15, label: "Stride" }), step("recovery", "walk", { s: 60, note: "walk" })], "Strides")], difficulty: 1 };
}

export function race(distanceKm: number, name: string): Built {
  return { type: "race", title: name, structure: [{ kind: "work", zone: "race", distance_m: Math.round(distanceKm * 1000), label: "Race" }], difficulty: 5 };
}
