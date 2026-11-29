/**
 * Training plan generator (deterministic — no AI). Produces a periodized,
 * validated plan of structured workouts from the runner's inputs.
 * Methodology is documented in docs/FUEL_RUN.md; the main rules:
 *  - start near recent sustainable volume, progress with conservative,
 *    ability-dependent weekly limits, cut back every 3rd/4th week, taper by event;
 *  - most running easy; 0–2 (rarely 3) quality sessions, never on consecutive days;
 *  - long run grows ≤ 2–3 km/week, capped by event, share of weekly volume and time;
 *  - beginners run/walk; returning runners re-enter with a graded progression;
 *  - every workout is structured; weekly totals are always the sum of workouts.
 */
import { addDays, differenceInCalendarDays, format, parseISO, startOfWeek } from "date-fns";
import { ASSESSMENT_VERSION, distanceLabel, eventClass, eventProfile, GOAL_INFO, minWeeksFor, peakFor, type DistanceKey, type GoalType } from "./catalog";
import { DEFAULT_EASY_PACE, equivalentTime, pacesFromEasyPace, pacesFromIndex, type PaceBias, type Zone, type ZonePaces } from "./performance";
import { buildStrengthSession, type StrengthPrefs } from "./strength";
import { computeTotals, isHardType, scaleStructure, type Segment, type Targets, type WorkoutType } from "./workout-model";
import * as W from "./workouts";
import { rank, type Ability, type Built } from "./workouts";
import { isDemanding, validatePlan, type ValidationIssue } from "./validate";

export const METHODOLOGY_VERSION = "fuelrun-plan-1";

export type Phase = "base" | "build" | "specific" | "peak" | "taper" | "race" | "recovery" | "maintain";
export type Preset = "conservative" | "recommended" | "challenging";

export interface RaceInput {
  id?: string | null;
  name: string;
  date: string;
  distanceKm: number;
  distanceKey?: string | null;
  priority?: "A" | "B" | "C";
  effort?: "race" | "controlled" | "training";
  targetTimeS?: number | null;
  terrain?: string | null;
}

export interface PlanInput {
  goal: GoalType;
  race?: RaceInput | null;
  secondaryRaces?: RaceInput[];
  /** custom challenge: distance and/or duration */
  custom?: { distanceKm?: number | null; durationMin?: number | null; date?: string | null; name?: string | null } | null;
  startDate: string;
  weeksOverride?: number | null;
  ability: Ability;
  returning: boolean;
  weeksOff?: number;
  age?: number | null;
  weeklyKm: number;
  longestKm: number;
  runsPerWeek: number;
  /** ISO weekdays 1 (Mon) … 7 (Sun) */
  availableDays: number[];
  longRunDay?: number | null;
  maxWeekdayMin?: number | null;
  maxWeekendMin?: number | null;
  limitedDays?: number[];
  volume: Preset;
  intensity: Preset;
  paceBias: PaceBias;
  fitnessIndex: number | null;
  easyPace?: number | null;
  prefersTime?: boolean;
  strength?: { mode: "fuel" | "own" | "combined" | "none"; sessions: number; placement: "separate" | "combined"; prefs: StrengthPrefs } | null;
  mobility?: { sessions: boolean } | null;
  limitations?: { avoidHills?: boolean; avoidSpeed?: boolean; painNow?: boolean } | null;
  unavailableDates?: string[];
  trail?: boolean;
}

export interface WorkoutDraft {
  week_number: number;
  scheduled_date: string;
  kind: "run" | "strength" | "mobility" | "cross" | "race";
  type: WorkoutType;
  title: string;
  phase: Phase;
  planned_distance_km: number | null;
  distance_estimated_km: number;
  planned_duration_min: number | null;
  difficulty: number;
  is_key: boolean;
  purpose: string | null;
  structure: Segment[];
  targets: Targets | Record<string, never>;
  session: Record<string, unknown> | null;
  race_id?: string | null;
}

export interface WeekDraft {
  week_number: number;
  start_date: string;
  phase: Phase;
  planned_km: number;
  target_km: number;
  is_cutback: boolean;
  focus: string;
}

export interface PlanDraft {
  title: string;
  goal_type: GoalType;
  start_date: string;
  end_date: string;
  methodology_version: string;
  weeks: WeekDraft[];
  workouts: WorkoutDraft[];
  summary: {
    phases: Array<{ phase: Phase; from: number; to: number }>;
    startKm: number;
    peakKm: number;
    peakLongKm: number;
    runsPerWeek: number;
    qualityPerWeek: number;
    raceKm: number | null;
    targetTimeS: number | null;
    paceBasis: Targets["basis"];
    notes: string[];
    assessmentVersion: string;
  };
  issues: ValidationIssue[];
}

export class PlanError extends Error {
  constructor(
    message: string,
    public code: "infeasible" | "invalid" | "input",
    public detail?: unknown,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------------------- dates

const iso = (d: Date) => format(d, "yyyy-MM-dd");
const addD = (date: string, n: number) => iso(addDays(parseISO(date), n));
const monday = (date: string) => iso(startOfWeek(parseISO(date), { weekStartsOn: 1 }));
export const isoWeekday = (date: string) => {
  const d = parseISO(date).getDay();
  return d === 0 ? 7 : d;
};
const dayDist = (a: number, b: number) => {
  const d = Math.abs(a - b);
  return Math.min(d, 7 - d);
};

// ---------------------------------------------------------------------------------------- feasibility

export interface Feasibility {
  status: "ok" | "caution" | "blocked";
  messages: string[];
  weeks: number;
  minWeeks: number | null;
  alternatives: Array<{ kind: "later_date"; date: string } | { kind: "shorter_distance"; key: DistanceKey; label: string } | { kind: "completion_plan" } | { kind: "base_first" }>;
}

export function weeksUntil(start: string, raceDate: string): number {
  return Math.floor(differenceInCalendarDays(parseISO(monday(raceDate)), parseISO(monday(start))) / 7) + 1;
}

/** Is this race goal responsible given current fitness and time? Never accelerates progression to fit a deadline. */
export function checkFeasibility(i: Pick<PlanInput, "ability" | "weeklyKm" | "longestKm" | "returning" | "startDate" | "limitations">, race: { date: string; distanceKm: number }): Feasibility {
  const weeks = weeksUntil(i.startDate, race.date);
  const prof = eventProfile(race.distanceKm);
  const minW = minWeeksFor(race.distanceKm, i.ability);
  const messages: string[] = [];
  const alternatives: Feasibility["alternatives"] = [];
  const label = distanceLabel(race.distanceKm);

  if (differenceInCalendarDays(parseISO(race.date), parseISO(i.startDate)) < 7) {
    return { status: "blocked", messages: ["Your race is less than a week away — there isn't time for a training plan. Rest well and run it comfortably; afterwards Fuel Run can build your next plan."], weeks, minWeeks: minW, alternatives: [{ kind: "later_date", date: addD(i.startDate, 7 * prof.idealWeeks) }] };
  }
  if (minW === null) {
    messages.push(`A ${label} needs more running background than your current training shows. Building toward it responsibly starts with a shorter goal.`);
    const shorter = (["half", "10k", "5k"] as DistanceKey[]).find((k) => k !== "custom" && peakFor(eventKm(k), i.ability) !== null && (minWeeksFor(eventKm(k), i.ability) ?? 99) <= weeks);
    if (shorter) alternatives.push({ kind: "shorter_distance", key: shorter, label: distanceLabel(eventKm(shorter), shorter) });
    alternatives.push({ kind: "base_first" });
    return { status: "blocked", messages, weeks, minWeeks: null, alternatives };
  }
  const baseShort = i.weeklyKm < prof.base.weekly || i.longestKm < prof.base.long;
  const ultra = race.distanceKm > 45;
  if (weeks < minW) {
    const completion = !ultra && weeks >= Math.ceil(minW * 0.75) && !baseShort && !i.returning;
    messages.push(`${weeks} week${weeks === 1 ? "" : "s"} is shorter than the ${minW} weeks Fuel Run recommends for a ${label} at your current level.`);
    alternatives.push({ kind: "later_date", date: addD(monday(i.startDate), 7 * (minW - 1) + 6) });
    const shorter = (["half", "10k", "5k"] as DistanceKey[]).find((k) => eventKm(k) < race.distanceKm && (minWeeksFor(eventKm(k), i.ability) ?? 99) <= weeks);
    if (shorter) alternatives.push({ kind: "shorter_distance", key: shorter, label: distanceLabel(eventKm(shorter), shorter) });
    if (completion) {
      alternatives.push({ kind: "completion_plan" });
      messages.push("A conservative, completion-focused plan is possible, but it won't include an accelerated build — focus on finishing comfortably.");
      return { status: "caution", messages, weeks, minWeeks: minW, alternatives };
    }
    return { status: "blocked", messages, weeks, minWeeks: minW, alternatives };
  }
  if (baseShort) {
    if (ultra || race.distanceKm >= 40) {
      messages.push(`Your current weekly volume and long runs are below the starting base Fuel Run uses for a ${label} (about ${prof.base.weekly} km a week and a ${prof.base.long} km long run).`);
      if (weeks < minW + 6) {
        alternatives.push({ kind: "later_date", date: addD(monday(i.startDate), 7 * (minW + 5) + 6) }, { kind: "base_first" });
        return { status: "blocked", messages, weeks, minWeeks: minW, alternatives };
      }
      messages.push("Your plan starts with an extended base phase to build up safely.");
    } else messages.push("Your plan begins with a gentle base phase before race-specific training.");
  }
  if (i.limitations?.painNow) messages.push("You mentioned current pain — the plan stays conservative. Please get it assessed if it persists or worsens.");
  return { status: messages.length ? "caution" : "ok", messages, weeks, minWeeks: minW, alternatives };
}

const eventKm = (k: DistanceKey) => ({ mile: 1.609344, "5k": 5, "10k": 10, "15k": 15, "10mi": 16.09344, half: 21.0975, "30k": 30, marathon: 42.195, "50k": 50, "50mi": 80.4672, "100k": 100, "100mi": 160.9344, custom: 10 })[k];

// ---------------------------------------------------------------------------------------- phases

function allocatePhases(n: number, taper: number, ability: Ability, returning: boolean, raceKm: number): Phase[] {
  const t = Math.min(taper, n >= 10 ? taper : n >= 6 ? 1 : 0);
  const r = n - t;
  let baseF = [0.4, 0.35, 0.3, 0.25, 0.2, 0.18][rank(ability)] + (returning ? 0.1 : 0);
  if (raceKm <= 5.5) baseF -= 0.05;
  let base = Math.round(r * baseF);
  const peak = r >= 12 ? 2 : r >= 7 ? 1 : 0;
  let specific = Math.round(r * (raceKm >= 40 ? 0.3 : 0.27));
  let build = r - base - specific - peak;
  if (r > 22) {
    // Long runway: extra time goes to base (volume plateaus there).
    base += build - Math.round(r * 0.25);
    build = Math.round(r * 0.25);
  }
  while (build < 0) {
    if (specific > 1) specific--;
    else if (base > 0) base--;
    build++;
  }
  if (r >= 4 && base === 0 && rank(ability) <= 1) {
    base = 1;
    if (build > 0) build--;
    else if (specific > 1) specific--;
  }
  return [...Array(base).fill("base"), ...Array(build).fill("build"), ...Array(specific).fill("specific"), ...Array(peak).fill("peak"), ...Array(t).fill("taper")] as Phase[];
}

// ---------------------------------------------------------------------------------------- volume

const RATE: Record<Ability, number> = { new: 0.08, developing: 0.1, recreational: 0.1, intermediate: 0.1, advanced: 0.11, competitive: 0.12 };
const PRESET_VOL: Record<Preset, number> = { conservative: 0.85, recommended: 1, challenging: 1.1 };

export function volumeProgression(o: { start: number; peak: number; weeks: Phase[]; ability: Ability; preset: Preset; cutEvery: number; taperFactors: number[]; firstWeekFraction: number }): Array<{ km: number; cutback: boolean }> {
  const rate = Math.max(0.05, RATE[o.ability] + (o.preset === "conservative" ? -0.02 : o.preset === "challenging" ? 0.02 : 0));
  const out: Array<{ km: number; cutback: boolean }> = [];
  let load = o.start;
  let sinceCut = 0;
  const taperStart = o.weeks.indexOf("taper");
  const preTaperPeak: number[] = [];
  for (let i = 0; i < o.weeks.length; i++) {
    const ph = o.weeks[i];
    if (ph === "taper") {
      const ti = i - taperStart;
      const ref = Math.max(...preTaperPeak, o.start);
      out.push({ km: ref * o.taperFactors[Math.min(ti, o.taperFactors.length - 1)], cutback: false });
      continue;
    }
    const nextIsTaper = o.weeks[i + 1] === "taper";
    sinceCut++;
    if (i > 0 && sinceCut >= o.cutEvery && !nextIsTaper && ph !== "maintain") {
      sinceCut = 0;
      out.push({ km: load * 0.78, cutback: true });
      continue;
    }
    if (i > 0) {
      const inc = Math.min(8, Math.max(1.5, load * rate));
      load = Math.min(o.peak, load + inc);
    }
    if (ph === "maintain") load = Math.min(load, o.peak);
    const km = i === 0 ? load * o.firstWeekFraction : load;
    preTaperPeak.push(load);
    out.push({ km, cutback: false });
  }
  return out.map((w) => ({ km: Math.round(w.km * 10) / 10, cutback: w.cutback }));
}

// ---------------------------------------------------------------------------------------- days

/** Choose run days from available days, maximizing spacing around the long run. */
export function chooseRunDays(available: number[], runs: number, longDay: number, ability: Ability): number[] {
  const others = available.filter((d) => d !== longDay);
  const k = Math.max(0, Math.min(others.length, runs - 1));
  let best: number[] = [];
  let bestScore = -Infinity;
  const combos = (arr: number[], n: number, startIdx = 0, acc: number[] = []): number[][] => (n === 0 ? [acc] : arr.slice(startIdx).flatMap((v, j) => combos(arr, n - 1, startIdx + j + 1, [...acc, v])));
  for (const c of combos(others, k)) {
    const set = [...c, longDay].sort((a, b) => a - b);
    let score = 0;
    for (let i = 0; i < set.length; i++) {
      const next = set[(i + 1) % set.length] + (i === set.length - 1 ? 7 : 0);
      const gap = next - set[i];
      if (set.length > 1 && gap === 1) score -= rank(ability) <= 1 ? 3 : 1;
      score += Math.min(gap, 3);
    }
    if (c.includes((longDay % 7) + 1) && rank(ability) <= 1) score -= 1;
    if (score > bestScore) {
      bestScore = score;
      best = set;
    }
  }
  return best.length ? best : [longDay];
}

/** Quality days: never adjacent to the long run or each other (wrapping across weeks). */
export function chooseQualityDays(runDays: number[], longDay: number, q: number): number[] {
  const cands = runDays.filter((d) => d !== longDay && dayDist(d, longDay) >= 2);
  let best: number[] = [];
  let bestScore = -Infinity;
  const total = 1 << cands.length;
  for (let mask = 1; mask < total; mask++) {
    const set = cands.filter((_, k) => mask & (1 << k));
    if (set.length > q) continue;
    if (set.some((a, x) => set.some((b, y) => x < y && dayDist(a, b) < 2))) continue;
    // More sessions first, then the most recovery around them.
    const score = set.length * 100 + Math.min(...set.map((d) => dayDist(d, longDay))) * 10 + (set.length > 1 ? Math.min(...set.flatMap((a, x) => set.slice(x + 1).map((b) => dayDist(a, b)))) : 0);
    if (score > bestScore) {
      bestScore = score;
      best = set;
    }
  }
  return best.sort((a, b) => a - b);
}

// ---------------------------------------------------------------------------------------- run/walk

/** Run/walk stages: [run seconds, walk seconds, repeats]. Original progression toward 30 min continuous. */
export const RUN_WALK_STAGES: Array<[number, number, number]> = [
  [60, 90, 8],
  [60, 60, 10],
  [90, 60, 9],
  [120, 60, 8],
  [180, 90, 6],
  [240, 60, 5],
  [300, 60, 4],
  [480, 60, 3],
  [600, 60, 2],
  [720, 60, 2],
  [900, 60, 2],
  [1200, 0, 1],
  [1500, 0, 1],
  [1800, 0, 1],
];

export function returnStartStage(weeksOff: number, injured: boolean): number {
  if (injured || weeksOff > 12) return 0;
  if (weeksOff > 6) return 3;
  if (weeksOff >= 3) return 5;
  return RUN_WALK_STAGES.length; // continuous running
}

// ---------------------------------------------------------------------------------------- purposes

const PURPOSE: Partial<Record<WorkoutType, string>> = {
  easy: "Builds aerobic fitness and durability while letting you recover from harder days.",
  recovery: "Keeps you moving after a hard effort without adding fatigue.",
  long: "Develops endurance, fat use and the confidence to keep going.",
  long_progressive: "Endurance plus practice finishing strong while tired.",
  long_fast_finish: "Teaches you to run with control at the end of a long effort.",
  long_race_pace: "Rehearses race pace and fueling on tired legs.",
  long_time: "Builds time on your feet — the key ingredient for long events.",
  steady: "Raises your aerobic ceiling at a controlled, sustainable effort.",
  tempo: "Improves the pace you can sustain before fatigue builds quickly.",
  tempo_broken: "Threshold work split into blocks so you can hold quality longer.",
  tempo_progressive: "Builds from steady to threshold to sharpen pacing control.",
  threshold: "Short breaks let you accumulate more time at threshold effort.",
  intervals: "Develops your aerobic capacity and running economy at faster speeds.",
  intervals_time: "Time-based intervals — great on any route or treadmill.",
  hills: "Strength and power that carry over to speed, with less impact than flat sprints.",
  fartlek: "Playful pace changes that build speed without rigid targets.",
  strides: "Short, relaxed accelerations keep your legs quick without real fatigue.",
  progression: "Starts easy and finishes strong — practising pacing and control.",
  race_pace: "Locks in the rhythm and effort of your goal race.",
  run_walk: "Builds the running habit and tissue tolerance step by step.",
  time_trial: "A benchmark to update your training paces and predictions.",
  shakeout: "Loosens your legs and settles nerves before race day.",
  race: "Race day — trust your training and follow your pacing plan.",
  strength: "Supports running economy, power and resilience.",
  mobility: "Maintains comfortable range of motion and helps you feel loose.",
};

// ---------------------------------------------------------------------------------------- generation

interface Ctx {
  input: PlanInput;
  targets: Targets;
  raceKm: number | null;
  raceZone: Zone;
  dayCap: (wd: number) => number;
  easyPace: number;
}

function draft(ctx: Ctx, b: Built, date: string, week: number, phase: Phase, extra: Partial<WorkoutDraft> = {}): WorkoutDraft {
  let structure = b.structure;
  let t = computeTotals(structure, ctx.targets.zones);
  // Fit within the day's time limit (never below 60% — then it's flagged by validation).
  const cap = ctx.dayCap(isoWeekday(date));
  if (b.type !== "race" && t.durationMin > cap && cap > 0) {
    const f = Math.max(0.6, cap / t.durationMin);
    structure = scaleStructure(structure, f);
    t = computeTotals(structure, ctx.targets.zones);
  }
  return {
    week_number: week,
    scheduled_date: date,
    kind: b.type === "race" ? "race" : "run",
    type: b.type,
    title: b.title,
    phase,
    planned_distance_km: t.distanceKm,
    distance_estimated_km: t.estimatedKm,
    planned_duration_min: t.durationMin,
    difficulty: b.difficulty,
    is_key: isHardType(b.type) || b.type === "race",
    purpose: PURPOSE[b.type] ?? null,
    structure,
    targets: ctx.targets,
    session: null,
    ...extra,
  };
}

function resolveTargets(i: PlanInput, raceKm: number | null): { targets: Targets; raceZone: Zone; easyPace: number; notes: string[] } {
  const notes: string[] = [];
  let zones: ZonePaces;
  let basis: Targets["basis"];
  if (i.fitnessIndex) {
    zones = pacesFromIndex(i.fitnessIndex, i.paceBias);
    basis = "performance";
  } else {
    const ep = i.easyPace ?? DEFAULT_EASY_PACE[i.ability];
    zones = pacesFromEasyPace(ep);
    basis = i.easyPace ? "easy_pace" : "estimate";
    notes.push("Without a recent all-out result, paces are broad estimates — run by effort and Fuel Run will refine them as you log workouts.");
  }
  let raceZone: Zone = "half";
  if (raceKm) {
    raceZone = raceKm >= 30 ? "marathon" : raceKm >= 15 ? "half" : raceKm >= 8 ? "tenk" : raceKm >= 3 ? "fivek" : "rep";
    // Race zone: goal pace if it's within a realistic band of current fitness, else current race-equivalent pace.
    const target = i.race?.targetTimeS ?? null;
    if (target && i.fitnessIndex) {
      const current = equivalentTime(i.fitnessIndex, raceKm);
      const ratio = target / current;
      if (ratio >= 0.94 && ratio <= 1.15) {
        const p = target / raceKm;
        zones.race = { min: Math.round(p * 0.99), max: Math.round(p * 1.01) };
      } else {
        const p = current / raceKm;
        zones.race = { min: Math.round(p * 0.99), max: Math.round(p * 1.02) };
        if (ratio < 0.94) notes.push("Your target is faster than current fitness supports, so race-pace sessions use your current race-equivalent pace. If your fitness improves, Fuel Run will update them.");
      }
    } else if (target) {
      const p = target / raceKm;
      zones.race = { min: Math.round(p * 0.99), max: Math.round(p * 1.02) };
    } else {
      zones.race = zones[raceZone] ? { ...zones[raceZone]! } : { ...zones.steady! };
    }
  } else zones.race = { ...zones.fivek! };
  const ez = zones.easy!;
  return { targets: { zones, basis, effortLed: basis !== "performance" }, raceZone, easyPace: (ez.min + ez.max) / 2, notes };
}

export function generatePlan(input: PlanInput): PlanDraft {
  const i: PlanInput = { ...input, availableDays: [...new Set(input.availableDays)].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b) };
  if (i.availableDays.length < 2) throw new PlanError("Choose at least two days a week you can run.", "input");
  const notes: string[] = [];

  // ---- goal → race km, dates, weeks
  let raceKm: number | null = null;
  let raceDate: string | null = null;
  let raceName = "";
  if (i.goal === "race") {
    if (!i.race) throw new PlanError("Add your race details.", "input");
    raceKm = i.race.distanceKm;
    raceDate = i.race.date;
    raceName = i.race.name;
  } else if (i.goal === "custom" && i.custom?.distanceKm && i.custom?.date) {
    raceKm = i.custom.distanceKm;
    raceDate = i.custom.date;
    raceName = i.custom.name || "Challenge day";
  } else if (i.goal === "speed") {
    raceKm = 5;
  }
  if (raceDate && raceDate <= i.startDate) throw new PlanError("The race date must be after the plan start.", "input");

  let start = i.startDate;
  let nWeeks: number;
  if (raceDate) {
    const feas = checkFeasibility(i, { date: raceDate, distanceKm: raceKm! });
    if (feas.status === "blocked") throw new PlanError(feas.messages.join(" "), "infeasible", feas);
    notes.push(...feas.messages);
    nWeeks = weeksUntil(start, raceDate);
    if (i.weeksOverride && i.weeksOverride >= 4 && i.weeksOverride < nWeeks) {
      start = monday(addD(monday(raceDate), -7 * (i.weeksOverride - 1)));
      nWeeks = i.weeksOverride;
    }
    if (nWeeks > 52) throw new PlanError("Fuel Run builds plans up to 52 weeks before a race. Start a base-building plan for now and create your race plan closer to the date.", "input");
  } else {
    nWeeks = Math.max(3, Math.min(26, i.weeksOverride ?? GOAL_INFO[i.goal].defaultWeeks));
  }

  const firstMonday = monday(start);
  const endDate = raceDate ?? addD(firstMonday, 7 * nWeeks - 1);

  const { targets, raceZone, easyPace, notes: paceNotes } = resolveTargets(i, raceKm);
  notes.push(...paceNotes);

  const weekdayCap = i.maxWeekdayMin ?? 90;
  const weekendCap = i.maxWeekendMin ?? Math.max(weekdayCap, 150);
  const limited = new Set(i.limitedDays ?? []);
  const dayCap = (wd: number) => (limited.has(wd) ? Math.min(45, weekdayCap) : wd >= 6 ? weekendCap : weekdayCap);
  const ctx: Ctx = { input: i, targets, raceKm, raceZone, dayCap, easyPace };

  // ---- runs per week & quality count
  const maxRuns = [3, 4, 5, 6, 6, 7][rank(i.ability)];
  const runs = Math.max(2, Math.min(i.availableDays.length, maxRuns, Math.max(3, i.runsPerWeek + 1)));
  let q = [0, 1, 1, 2, 2, 2][rank(i.ability)];
  if (i.intensity === "conservative") q = Math.max(0, q - 1);
  if (i.intensity === "challenging" && rank(i.ability) >= 3 && runs >= 5) q = Math.min(3, q + 1);
  q = Math.min(q, runs >= 4 ? runs - 2 : runs === 3 ? 1 : 0);
  if (i.limitations?.avoidSpeed || i.limitations?.painNow) q = 0;
  if (["start", "fitness", "offseason"].includes(i.goal)) q = Math.min(q, 1);
  if (i.goal === "maintain" || i.goal === "mileage" || i.goal === "base") q = Math.min(q, 1);

  // ---- long run day
  const longDay = i.longRunDay && i.availableDays.includes(i.longRunDay) ? i.longRunDay : ([7, 6].find((d) => i.availableDays.includes(d)) ?? i.availableDays[i.availableDays.length - 1]);
  const runDays = chooseRunDays(i.availableDays, runs, longDay, i.ability);
  const qDays = chooseQualityDays(runDays, longDay, q);
  if (qDays.length < q) {
    notes.push("Your available days don't allow two hard sessions with recovery between them, so the plan uses fewer quality sessions.");
    q = qDays.length;
  }

  // ---- phases
  const prof = raceKm ? eventProfile(raceKm) : null;
  let phases: Phase[];
  if (raceDate) phases = allocatePhases(nWeeks, prof!.taperWeeks, i.ability, i.returning, raceKm!);
  else if (i.goal === "speed") phases = allocatePhases(nWeeks, 1, i.ability, i.returning, 5);
  else if (i.goal === "maintain") phases = Array(nWeeks).fill("maintain");
  else if (i.goal === "offseason") phases = Array(nWeeks).fill("recovery");
  else if (i.goal === "base" || i.goal === "start" || i.goal === "fitness" || i.goal === "return") phases = Array(nWeeks).fill("base");
  else phases = [...Array(Math.ceil(nWeeks * 0.4)).fill("base"), ...Array(nWeeks - Math.ceil(nWeeks * 0.4)).fill("build")];

  // ---- volume
  const firstWeekDays = differenceInCalendarDays(parseISO(addD(firstMonday, 7)), parseISO(start));
  const firstWeekFraction = Math.max(0.3, Math.min(1, firstWeekDays / 7));
  const returnStage = i.goal === "start" || i.ability === "new" ? 0 : i.returning ? returnStartStage(i.weeksOff ?? 0, Boolean(i.limitations?.painNow)) : RUN_WALK_STAGES.length;
  const runWalk = returnStage < RUN_WALK_STAGES.length;

  // At least ~3 km per run, but never more than a modest step above what the runner does now.
  let startKm = Math.max(Math.min(runs * 3, i.weeklyKm + 4), i.weeklyKm * (i.returning ? 0.7 : 0.95));
  let peak: number;
  const preset = PRESET_VOL[i.volume];
  if (raceKm && i.goal !== "speed") peak = (peakFor(raceKm, i.ability) ?? Math.max(startKm, 30)) * preset;
  else if (i.goal === "speed") peak = (peakFor(5, i.ability) ?? 30) * preset;
  else if (i.goal === "mileage") peak = Math.max(startKm * (1.25 + 0.1 * (preset - 1) * 10), startKm + 8);
  else if (i.goal === "endurance") peak = Math.max(startKm * 1.25, startKm + 6);
  else if (i.goal === "base") peak = startKm * 1.2;
  else if (i.goal === "fitness") peak = startKm * 1.12;
  else if (i.goal === "offseason") {
    startKm = Math.max(runs * 3, i.weeklyKm * 0.65);
    peak = startKm;
  } else if (i.goal === "maintain") peak = Math.max(startKm, i.weeklyKm);
  else peak = startKm * 1.2;
  if (startKm > peak) peak = Math.min(startKm, peak * 1.25);
  if (startKm > peak) startKm = peak;
  // Time cap: weekly volume must fit the runner's available time.
  const weeklyMinutes = runDays.reduce((s, d) => s + dayCap(d), 0) * 0.85;
  const timeCapKm = (weeklyMinutes * 60) / (easyPace * 1.03);
  if (peak > timeCapKm) {
    peak = timeCapKm;
    notes.push("Peak weekly volume is limited by the time you have available on your running days.");
  }
  startKm = Math.min(startKm, peak);
  const cutEvery = rank(i.ability) <= 1 || i.returning || (i.age ?? 0) >= 50 ? 3 : 4;
  const taperFactors = prof?.taperWeeks === 3 ? [0.8, 0.62, 0.45] : prof?.taperWeeks === 2 ? [0.75, 0.5] : [0.6];
  const vol = volumeProgression({ start: startKm, peak, weeks: phases, ability: i.ability, preset: i.volume, cutEvery, taperFactors: raceKm ? taperFactors : [0.7], firstWeekFraction });

  // ---- long run progression
  const longPeakBase = prof ? prof.long[0] + (prof.long[1] - prof.long[0]) * [0, 0.15, 0.4, 0.65, 0.85, 1][rank(i.ability)] : i.goal === "endurance" ? Math.max(i.longestKm * 1.5, 12) : Math.max(i.longestKm, 8);
  const longPeak = Math.min(longPeakBase * (i.volume === "conservative" ? 0.92 : 1), ((prof?.longCapMin ?? 150) * 60) / (easyPace * 1.03), (Math.min(dayCap(longDay), prof?.longCapMin ?? 999) * 60) / (easyPace * 1.03));
  if (prof && longPeak < longPeakBase * 0.9) notes.push(`Long runs are capped by the time you have on your long-run day (about ${Math.round(dayCap(longDay))} minutes).`);
  let longLoad = Math.max(Math.min(i.longestKm * (i.returning ? 0.8 : 1), longPeak), Math.min(4, longPeak));
  const longInc = raceKm && raceKm > 45 ? 3 : rank(i.ability) >= 3 ? 2.5 : 2;

  const weeks: WeekDraft[] = [];
  const workouts: WorkoutDraft[] = [];
  // Run/walk pacing: beginners reach 30 min continuous by the end; returning runners by ~60% of the plan.
  const rwLast = RUN_WALK_STAGES.length - 1;
  const beginnerRw = i.goal === "start" || i.ability === "new";
  const rwWeeks = beginnerRw ? nWeeks - (raceDate ? 1 : 0) : Math.max(2, Math.round(nWeeks * 0.6));
  const rwPerWeek = Math.min(beginnerRw ? 1.5 : 2, Math.max(0.5, (rwLast - returnStage) / Math.max(1, rwWeeks - 1)));
  let stageF = returnStage;
  let stage = returnStage;
  let qualityRot = 0;
  let lastActual: number | null = null;
  let longRot = 0;
  const unavailable = new Set(i.unavailableDates ?? []);
  const strength = i.strength && i.strength.mode !== "none" && i.strength.mode !== "own" ? i.strength : null;

  for (let w = 0; w < nWeeks; w++) {
    const wkStart = addD(firstMonday, 7 * w);
    const phase = phases[w];
    const cutback = vol[w].cutback;
    let targetKm = vol[w].km;
    // Never jump far beyond what was actually planned in recent weeks (e.g. after run/walk weeks).
    if (lastActual !== null && !cutback && phase !== "taper") targetKm = Math.min(targetKm, lastActual + Math.max(4, lastActual * 0.2));
    const isRaceWeek = raceDate !== null && w === nWeeks - 1;
    const dateOf = (wd: number) => addD(wkStart, wd - 1);
    const usable = (wd: number) => {
      const d = dateOf(wd);
      return d >= start && d <= endDate && !unavailable.has(d) && (!raceDate || d < raceDate || (isRaceWeek && d === raceDate));
    };
    const weekWorkouts: WorkoutDraft[] = [];

    // Long run for this week
    if (!cutback && phase !== "taper") longLoad = Math.min(longPeak, longLoad + (w === 0 ? 0 : longInc));
    let longKm = cutback ? longLoad * 0.75 : longLoad;
    if (phase === "taper") {
      const tIdx = phases.indexOf("taper");
      longKm = w === nWeeks - 1 ? 0 : longPeak * (w - tIdx === 0 ? 0.7 : 0.55);
    }
    const longEvent = (raceKm ?? 0) >= 28;
    const share = runDays.length <= 2 ? 0.6 : targetKm < 30 ? 0.45 : targetKm < 45 ? 0.42 : targetKm < 60 ? (longEvent ? 0.42 : 0.36) : longEvent ? 0.38 : 0.32;
    longKm = Math.max(Math.min(longKm, targetKm * share), Math.min(4, targetKm * 0.45));

    stage = Math.round(stageF);
    if (runWalk && (beginnerRw || stage <= rwLast)) {
      // Run/walk weeks: 3–4 sessions, time based. Cut-back weeks repeat the previous stage.
      const s = RUN_WALK_STAGES[Math.min(stage, rwLast)];
      const days = runDays.slice(0, Math.min(runDays.length, rank(i.ability) <= 0 ? 3 : 4)).filter(usable);
      for (const d of days) {
        if (isRaceWeek && dateOf(d) >= addD(raceDate!, -2)) continue;
        const b = W.runWalk(s[0], s[1], s[2]);
        weekWorkouts.push(draft(ctx, b, dateOf(d), w + 1, phase));
      }
      if (isRaceWeek && raceDate) {
        weekWorkouts.push(draft(ctx, W.race(raceKm!, raceName || distanceLabel(raceKm!)), raceDate, w + 1, "race", { race_id: i.race?.id ?? null, purpose: "Race day — run/walk is a perfectly good race strategy. Start easy and enjoy it." }));
      }
      if (!cutback || beginnerRw) stageF += rwPerWeek;
    } else {
      const longDate = dateOf(longDay);
      // Quality sessions this week
      let qThis = q;
      if (cutback) qThis = Math.max(0, q - 1);
      if (phase === "base") qThis = Math.min(qThis, rank(i.ability) >= 4 ? 2 : 1);
      if (phase === "recovery") qThis = Math.min(qThis, 1);
      if (phase === "taper") qThis = Math.min(1, q);
      if (i.ability === "new") qThis = 0;
      let thisQDays = qDays.slice(0, qThis).filter(usable);
      const used = new Set<number>();

      // Race day
      if (isRaceWeek && raceDate) {
        const raceWd = isoWeekday(raceDate);
        weekWorkouts.push(draft(ctx, W.race(raceKm!, raceName || distanceLabel(raceKm!)), raceDate, w + 1, "race", { race_id: i.race?.id ?? null, purpose: PURPOSE.race! }));
        used.add(raceWd);
        // Shakeout the day before if it's a run day (or any available day)
        const dayBefore = raceWd === 1 ? 7 : raceWd - 1;
        if (raceWd > 1 && usable(dayBefore) && runs >= 4) {
          weekWorkouts.push(draft(ctx, W.shakeout(), dateOf(dayBefore), w + 1, "taper"));
          used.add(dayBefore);
        }
      }

      // Long run
      // A short partial first week gets easy running only (no token "long run").
      // Never in race week or within 3 days of the race (the day then gets an easy run instead).
      const nearRace = raceDate !== null && (isRaceWeek || longDate >= addD(raceDate, -3));
      if (longKm >= 3 && !nearRace && usable(longDay) && !used.has(longDay) && !(w === 0 && firstWeekFraction < 0.6)) {
        let variant: W.LongVariant = "long";
        if (rank(i.ability) >= 2 && !cutback) {
          if ((phase === "specific" || phase === "peak") && raceKm && raceKm >= 15 && raceKm <= 45) variant = longRot++ % 2 === 0 ? (rank(i.ability) >= 3 ? "long_race_pace" : "long_fast_finish") : "long";
          else if (phase === "build" && longRot++ % 3 === 2) variant = "long_progressive";
        }
        if (raceKm && raceKm > 45 && (i.trail || raceKm > 60)) variant = "long_time";
        const b = W.longRun(longKm, variant, { raceZone, durationMin: (longKm * easyPace * 1.05) / 60, ability: i.ability });
        weekWorkouts.push(draft(ctx, b, longDate, w + 1, phase));
        used.add(longDay);
        // A long run with faster segments counts as one of the week's quality sessions.
        if (variant !== "long" && variant !== "long_time" && thisQDays.length >= 2) thisQDays = thisQDays.slice(0, thisQDays.length - 1);
        // Back-to-back for longer ultras (Saturday before a Sunday long run, if available)
        if (raceKm && raceKm > 60 && !cutback && (phase === "specific" || phase === "peak")) {
          const prev = longDay === 1 ? 7 : longDay - 1;
          if (runDays.includes(prev) && usable(prev) && !thisQDays.includes(prev)) {
            weekWorkouts.push(draft(ctx, W.longRun(longKm * 0.55, "long"), dateOf(prev), w + 1, phase, { title: "Back-to-Back Long Run (day 1)" }));
            used.add(prev);
          }
        }
      }

      // Quality sessions
      for (const d of thisQDays) {
        if (used.has(d)) continue;
        const date = dateOf(d);
        if (raceDate && date >= addD(raceDate, -3) && date < raceDate) continue; // nothing hard in the last 3 days
        const budget = Math.max(5, targetKm * (q >= 2 ? 0.17 : 0.2));
        const b = pickQuality(i, phase, raceKm, raceZone, qualityRot++, budget, cutback);
        if (!b) continue;
        const qd = draft(ctx, b, date, w + 1, phase);
        // Sessions have a minimum size (warm-up, reps, cool-down); at low volume a second one would overshoot the week.
        const soFar = weekWorkouts.filter((x) => x.kind === "run").reduce((s, x) => s + (x.planned_distance_km ?? 0), 0);
        if (weekWorkouts.some((x) => x.kind === "run" && x.is_key) && soFar + (qd.planned_distance_km ?? 0) > targetKm * 1.1) continue;
        weekWorkouts.push(qd);
        used.add(d);
      }

      // Easy runs fill the remaining volume
      const easyDays = runDays.filter((d) => !used.has(d) && usable(d) && !(raceDate && dateOf(d) > raceDate));
      const done = weekWorkouts.filter((x) => x.kind !== "race").reduce((s, x) => s + (x.planned_distance_km ?? 0), 0);
      // Race week: the race itself carries most of the week's load.
      const remaining = Math.max(0, (isRaceWeek && raceKm ? Math.max(targetKm * 0.5, targetKm - raceKm * 0.6) : targetKm) - done);
      const minEasy = rank(i.ability) <= 1 ? 2.5 : 3;
      let count = easyDays.length;
      while (count > 0 && remaining / count < minEasy && weekWorkouts.length + count > 2) count--;
      const daysForEasy = easyDays
        .sort((a, b) => (dayDist(b, longDay) === 1 ? -1 : 0) - (dayDist(a, longDay) === 1 ? -1 : 0) || a - b)
        .slice(0, count)
        .sort((a, b) => a - b);
      const per = count ? remaining / count : 0;
      let stridesAdded = 0;
      for (const d of daysForEasy) {
        const date = dateOf(d);
        const afterLong = d === (longDay % 7) + 1 && used.has(longDay);
        const maxEasy = Math.max(minEasy, Math.min(longKm > 0 ? longKm * 0.8 : 12, (dayCap(d) * 60) / easyPace));
        const kmE = Math.max(minEasy, Math.min(per, maxEasy));
        let b: Built;
        const timeBased = i.prefersTime || (targets.effortLed && rank(i.ability) <= 1);
        if (afterLong && rank(i.ability) >= 2) b = W.recovery(Math.max(minEasy, kmE * 0.8));
        else if (!cutback && rank(i.ability) >= 2 && !weekWorkouts.some((x) => x.is_key && dayDist(isoWeekday(x.scheduled_date), d) === 1) && stridesAdded < (q >= 2 ? 1 : 2) && phase !== "recovery" && !i.limitations?.avoidSpeed && !(raceDate && date >= addD(raceDate, -1))) {
          b = W.strides(kmE, rank(i.ability) >= 3 ? 6 : 4);
          stridesAdded++;
        } else b = timeBased ? W.easy(kmE, { timeMin: Math.round((kmE * easyPace) / 60 / 5) * 5 }) : W.easy(kmE);
        weekWorkouts.push(draft(ctx, b, date, w + 1, phase));
      }
    }

    // Strength & mobility
    if (strength && strength.sessions > 0) {
      const runSet = new Set(weekWorkouts.filter((x) => x.kind !== "strength").map((x) => isoWeekday(x.scheduled_date)));
      const keyDays = new Set(weekWorkouts.filter((x) => x.is_key).map((x) => isoWeekday(x.scheduled_date)));
      const sessions = phase === "taper" ? (isRaceWeek ? 0 : 1) : strength.sessions;
      const focusBase = cutback || phase === "taper" || phase === "recovery" ? "maintenance" : "full";
      const candidates = (strength.placement === "combined" ? [...keyDays].filter((d) => d !== longDay) : i.availableDays.filter((d) => !runSet.has(d)).concat([...runSet].filter((d) => !keyDays.has(d))))
        .filter((d) => usable(d) && !keyDays.has((d % 7) + 1))
        .filter((d, idx, arr) => arr.indexOf(d) === idx);
      const chosen: number[] = [];
      for (const d of candidates) {
        if (chosen.length >= sessions) break;
        if (chosen.every((c) => dayDist(c, d) >= 2)) chosen.push(d);
      }
      chosen.sort((a, b) => a - b).forEach((d, idx) => {
        const nextKey = keyDays.has((d % 7) + 1);
        const session = buildStrengthSession(strength.prefs, focusBase === "maintenance" ? "maintenance" : nextKey ? "lower_light" : "full", w + idx);
        weekWorkouts.push({ week_number: w + 1, scheduled_date: dateOf(d), kind: "strength", type: "strength", title: focusBase === "maintenance" ? "Strength · Maintenance" : "Running Strength", phase, planned_distance_km: null, distance_estimated_km: 0, planned_duration_min: session.minutes, difficulty: 2, is_key: false, purpose: PURPOSE.strength!, structure: [], targets: {}, session: session as unknown as Record<string, unknown> });
      });
    }
    if (i.mobility?.sessions) {
      const busy = new Set(weekWorkouts.map((x) => isoWeekday(x.scheduled_date)));
      const free = [1, 2, 3, 4, 5, 6, 7].filter((d) => !busy.has(d) && usable(d)).slice(0, isRaceWeek ? 1 : 2);
      for (const d of free) {
        const routine = isRaceWeek || phase === "taper" ? "recovery_flow" : "lower_mobility";
        weekWorkouts.push({ week_number: w + 1, scheduled_date: dateOf(d), kind: "mobility", type: "mobility", title: routine === "recovery_flow" ? "Recovery Flow" : "Lower-Body Mobility", phase, planned_distance_km: null, distance_estimated_km: 0, planned_duration_min: routine === "recovery_flow" ? 12 : 15, difficulty: 1, is_key: false, purpose: PURPOSE.mobility!, structure: [], targets: {}, session: { routine } });
      }
    }

    weekWorkouts.sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date));
    workouts.push(...weekWorkouts);
    const plannedKm = Math.round(weekWorkouts.filter((x) => x.kind === "run" || x.kind === "race").reduce((s, x) => s + (x.planned_distance_km ?? 0), 0) * 100) / 100;
    if (!cutback && phase !== "taper" && plannedKm > 0) lastActual = Math.max(lastActual ?? 0, w === 0 ? plannedKm / firstWeekFraction : plannedKm);
    weeks.push({ week_number: w + 1, start_date: wkStart, phase: isRaceWeek ? "race" : phase, planned_km: plannedKm, target_km: targetKm, is_cutback: cutback, focus: weekFocus(isRaceWeek ? "race" : phase, cutback, runWalk && (beginnerRw || stage <= rwLast)) });
  }

  // ---- secondary races
  for (const sr of i.secondaryRaces ?? []) applySecondaryRace(ctx, workouts, weeks, sr, raceDate, notes);
  enforceRecovery(ctx, workouts, weeks, raceDate);
  fitProgression(ctx, workouts, weeks, i.weeklyKm);

  const phasesSummary: PlanDraft["summary"]["phases"] = [];
  weeks.forEach((w) => {
    const last = phasesSummary[phasesSummary.length - 1];
    if (last && last.phase === w.phase) last.to = w.week_number;
    else phasesSummary.push({ phase: w.phase, from: w.week_number, to: w.week_number });
  });

  const plan: PlanDraft = {
    title: planTitle(i, raceKm, raceName),
    goal_type: i.goal,
    start_date: start,
    end_date: endDate,
    methodology_version: METHODOLOGY_VERSION,
    weeks,
    workouts,
    summary: {
      phases: phasesSummary,
      startKm: (firstWeekFraction < 1 && weeks.length > 1 ? weeks[1] : weeks[0])?.planned_km ?? 0,
      peakKm: Math.max(...weeks.map((w) => w.planned_km)),
      peakLongKm: Math.max(0, ...workouts.filter((w) => w.type.startsWith("long")).map((w) => w.planned_distance_km ?? 0)),
      runsPerWeek: runs,
      qualityPerWeek: q,
      raceKm,
      targetTimeS: i.race?.targetTimeS ?? null,
      paceBasis: targets.basis,
      notes,
      assessmentVersion: ASSESSMENT_VERSION,
    },
    issues: [],
  };
  plan.issues = validatePlan(plan, { ability: i.ability, availableDays: i.availableDays, raceDate, startKm: i.weeklyKm, limitations: i.limitations ?? null });
  const errors = plan.issues.filter((x) => x.severity === "error");
  if (errors.length) throw new PlanError(`The generated plan failed validation: ${errors.map((e) => e.message).join("; ")}`, "invalid", errors);
  return plan;
}

function pickQuality(i: PlanInput, phase: Phase, raceKm: number | null, raceZone: Zone, rot: number, budget: number, cutback: boolean): Built | null {
  const a = i.ability;
  const hillsOk = !i.limitations?.avoidHills;
  const scale = cutback ? 0.75 : phase === "taper" ? 0.6 : phase === "base" ? 0.8 : phase === "peak" ? 1.1 : 1;
  const ev = raceKm ?? (i.goal === "speed" ? 5 : 10);
  if (phase === "taper") return W.racePace(budget * 0.8, a, ev, raceZone === "rep" ? "rep" : raceZone, 0.5);
  if (rank(a) <= 1) return rot % 2 === 0 ? W.fartlek(budget, a) : hillsOk && phase !== "base" ? W.hills(budget, a) : W.progression(budget);
  if (phase === "base" || phase === "recovery" || i.goal === "base" || i.goal === "offseason" || i.goal === "fitness") {
    const opts = [W.fartlek(budget, a), hillsOk ? W.hills(budget, a) : W.progression(budget), W.progression(budget)];
    return opts[rot % opts.length];
  }
  if (i.goal === "maintain" || i.goal === "mileage" || i.goal === "endurance") {
    const opts = [W.tempo(budget, a, scale), W.fartlek(budget, a), W.steady(budget)];
    return opts[rot % opts.length];
  }
  if (phase === "build") {
    if (ev <= 5.5) return rot % 2 === 0 ? W.intervals(budget, a, ev, scale) : W.threshold(budget, a, scale);
    if (ev <= 12) return rot % 2 === 0 ? W.threshold(budget, a, scale) : W.intervals(budget, a, ev, scale);
    if (ev <= 45) return [W.threshold(budget, a, scale), W.tempo(budget, a, scale, rot % 4 === 1 ? "tempo_broken" : "tempo"), W.intervals(budget, a, ev, scale)][rot % 3];
    return rot % 2 === 0 ? W.tempo(budget, a, scale) : hillsOk ? W.hills(budget, a) : W.steady(budget);
  }
  // specific / peak
  if (ev <= 3) return rot % 2 === 0 ? W.racePace(budget, a, ev, "rep", scale) : W.intervals(budget, a, 5, scale);
  if (ev <= 5.5) return rot % 2 === 0 ? W.intervals(budget, a, 5, scale) : W.racePace(budget, a, ev, "fivek", scale);
  if (ev <= 12) return rot % 2 === 0 ? W.racePace(budget, a, ev, "tenk", scale) : W.threshold(budget, a, scale);
  if (ev <= 25) return rot % 2 === 0 ? W.racePace(budget, a, ev, "half", scale) : W.threshold(budget, a, scale);
  if (ev <= 45) return rot % 2 === 0 ? W.racePace(budget, a, ev, "marathon", scale) : rot % 4 === 1 ? W.threshold(budget, a, scale) : W.tempo(budget, a, scale, "tempo_progressive");
  return rot % 2 === 0 ? (hillsOk ? W.hills(budget, a) : W.steady(budget)) : W.tempo(budget, a, scale);
}

function weekFocus(phase: Phase, cutback: boolean, runWalk: boolean): string {
  if (runWalk) return "Building the running habit with run/walk sessions";
  if (cutback) return "Recovery week — lighter volume so your body can absorb the work";
  return {
    base: "Aerobic base: easy volume, strides and relaxed consistency",
    build: "Building volume and introducing focused quality sessions",
    specific: "Race-specific work at and around goal pace",
    peak: "Highest training demands — protect your recovery",
    taper: "Taper: less volume, keep a little sharpness",
    race: "Race week — rest, fuel, and trust your training",
    recovery: "Lighter, varied running to recharge",
    maintain: "Consistent running to hold your fitness",
  }[phase];
}

function planTitle(i: PlanInput, raceKm: number | null, raceName: string): string {
  if (i.goal === "race" && raceKm) return `${distanceLabel(raceKm, i.race?.distanceKey)} · ${raceName}`.slice(0, 120);
  if (i.goal === "custom" && raceName) return raceName.slice(0, 120);
  return GOAL_INFO[i.goal].label;
}

/**
 * Integrate a B/C race: it replaces that day's workout; hard sessions nearby are
 * eased (2 days before; recovery days after scale with distance and effort), and
 * a long run within 2 days of an all-out race is dropped (the race replaces it).
 */
export function applySecondaryRace(ctx: Ctx, workouts: WorkoutDraft[], weeks: WeekDraft[], sr: RaceInput, aRaceDate: string | null, notes: string[]) {
  const date = sr.date;
  const wk = weeks.find((w) => w.start_date <= date && addD(w.start_date, 6) >= date);
  if (!wk) {
    notes.push(`${sr.name} falls outside this plan's dates, so it isn't included.`);
    return;
  }
  let effort = sr.effort ?? (sr.priority === "C" ? "training" : "race");
  if (aRaceDate && differenceInCalendarDays(parseISO(aRaceDate), parseISO(date)) < 14 && effort === "race") {
    effort = "controlled";
    notes.push(`${sr.name} is close to your main race, so it's planned as a controlled effort rather than all-out.`);
  }
  for (let k = workouts.length - 1; k >= 0; k--) if (workouts[k].scheduled_date === date && workouts[k].kind !== "strength") workouts.splice(k, 1);
  const raceDraft = draft(ctx, W.race(sr.distanceKm, sr.name), date, wk.week_number, wk.phase, { race_id: sr.id ?? null, purpose: effort === "race" ? "Tune-up race — a full effort that also tests your fitness." : effort === "controlled" ? "Run this race at a controlled, strong effort — not all-out." : "Enjoy this race as a training run at a comfortable effort.", is_key: effort !== "training", difficulty: effort === "race" ? 5 : effort === "controlled" ? 4 : 3 });
  raceDraft.title = `${sr.name} (${sr.priority ?? "B"} race)`;
  workouts.push(raceDraft);
  const before = effort === "race" ? 2 : 1;
  const after = effort === "race" ? Math.max(3, Math.min(10, Math.round(sr.distanceKm / 3))) : effort === "controlled" ? 2 : 1;
  for (const w of workouts) {
    if (w === raceDraft || w.kind !== "run") continue;
    const diff = differenceInCalendarDays(parseISO(w.scheduled_date), parseISO(date));
    if ((diff < 0 && -diff <= before) || (diff > 0 && diff <= after)) {
      if (w.type.startsWith("long") && effort === "race" && Math.abs(diff) <= 2) {
        w.type = "recovery";
        const b = W.recovery(Math.min(6, (w.planned_distance_km ?? 6) * 0.4));
        Object.assign(w, rebuild(ctx, b, w));
      } else if (isHardType(w.type) && !w.type.startsWith("long")) {
        const b = W.easy(Math.min(8, Math.max(3, (w.planned_distance_km ?? 6) * 0.7)));
        Object.assign(w, rebuild(ctx, b, w));
      }
    }
  }
  workouts.sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date));
  for (const w of weeks) w.planned_km = Math.round(workouts.filter((x) => x.week_number === w.week_number && (x.kind === "run" || x.kind === "race")).reduce((s, x) => s + (x.planned_distance_km ?? 0), 0) * 100) / 100;
  wk.focus = `Includes ${sr.name}`;
}

/**
 * Final safety pass over the whole schedule: nothing demanding in the 3 days before
 * the main race, and never two demanding days in a row (deliberate back-to-back long
 * runs excepted). Races and long runs are kept; the other session is eased.
 */
function enforceRecovery(ctx: Ctx, workouts: WorkoutDraft[], weeks: WeekDraft[], raceDate: string | null) {
  const ease = (w: WorkoutDraft) => {
    const km = w.planned_distance_km ?? 6;
    Object.assign(w, rebuild(ctx, w.type.startsWith("long") ? W.recovery(Math.min(6, Math.max(3, km * 0.4))) : W.easy(Math.min(8, Math.max(3, km * 0.7))), w));
  };
  const isLong = (w: WorkoutDraft) => w.type.startsWith("long");
  let changed = false;
  if (raceDate) {
    for (const w of workouts) {
      if (w.kind === "run" && isDemanding(w) && w.scheduled_date < raceDate && w.scheduled_date >= addD(raceDate, -3)) {
        ease(w);
        changed = true;
      }
    }
  }
  for (let guard = 0; guard < 100; guard++) {
    const hard = workouts.filter((w) => (w.kind === "run" || w.kind === "race") && isDemanding(w)).sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date));
    let fixed = false;
    for (let k = 1; k < hard.length; k++) {
      const [a, b] = [hard[k - 1], hard[k]];
      if (differenceInCalendarDays(parseISO(b.scheduled_date), parseISO(a.scheduled_date)) >= 2 || (isLong(a) && isLong(b))) continue;
      // Keep races, then long runs; ease the other (the later one if both are the same kind).
      const score = (w: WorkoutDraft) => (w.kind === "race" ? 2 : isLong(w) ? 1 : 0);
      const victim = score(a) < score(b) ? a : b;
      if (victim.kind === "race") continue; // two races back to back: left to validation
      ease(victim);
      fixed = changed = true;
      break;
    }
    if (!fixed) break;
  }
  if (changed) for (const w of weeks) w.planned_km = Math.round(workouts.filter((x) => x.week_number === w.week_number && (x.kind === "run" || x.kind === "race")).reduce((s, x) => s + (x.planned_distance_km ?? 0), 0) * 100) / 100;
}

/**
 * Final volume guard, using the same rule as validatePlan: a normal week may not exceed
 * the biggest earlier week (or the runner's current volume) by more than max(5 km, 25%).
 * Session minimums (warm-up, reps, cool-down) can overshoot small weeks, so trim the
 * easy and long runs first, then turn quality sessions into easy runs if still needed.
 */
function fitProgression(ctx: Ctx, workouts: WorkoutDraft[], weeks: WeekDraft[], currentKm: number) {
  const FLEX = new Set<string>(["easy", "recovery", "strides", "steady", "long"]);
  const total = (list: WorkoutDraft[]) => Math.round(list.reduce((s, x) => s + (x.planned_distance_km ?? 0), 0) * 100) / 100;
  let ref = currentKm;
  for (const wk of weeks) {
    if (wk.phase === "taper" || wk.phase === "race") continue;
    const runs = workouts.filter((x) => x.week_number === wk.week_number && (x.kind === "run" || x.kind === "race"));
    if (runs.length && runs.every((x) => x.type === "run_walk")) {
      ref = Math.max(ref, wk.planned_km);
      continue;
    }
    const allowed = ref + Math.max(5, ref * 0.25);
    if (ref > 0 && !wk.is_cutback && wk.planned_km > allowed) {
      const goal = allowed - 0.3;
      const flex = runs.filter((x) => x.kind === "run" && FLEX.has(x.type));
      const flexKm = total(flex);
      if (flexKm > 0) {
        const f = Math.max(0.6, Math.min(1, (goal - (wk.planned_km - flexKm)) / flexKm));
        for (const x of flex) {
          const structure = scaleStructure(x.structure, f);
          const t = computeTotals(structure, ctx.targets.zones);
          Object.assign(x, { structure, planned_distance_km: t.distanceKm, distance_estimated_km: t.estimatedKm, planned_duration_min: t.durationMin });
        }
        wk.planned_km = total(runs);
      }
      for (const x of [...runs].reverse()) {
        if (wk.planned_km <= allowed) break;
        if (x.kind !== "run" || !x.is_key || x.type.startsWith("long")) continue;
        const km = Math.max(3, Math.min(8, (x.planned_distance_km ?? 6) - (wk.planned_km - goal)));
        Object.assign(x, rebuild(ctx, W.easy(km), x));
        wk.planned_km = total(runs);
      }
    }
    if (!wk.is_cutback) ref = Math.max(ref, wk.planned_km);
  }
  // Long-run share of the week (same limits as validatePlan), e.g. after a tune-up race eased the week.
  for (const wk of weeks) {
    const runs = workouts.filter((x) => x.week_number === wk.week_number && (x.kind === "run" || x.kind === "race"));
    const limit = runs.length <= 2 ? 0.72 : runs.length === 3 ? 0.6 : 0.55;
    for (const x of runs.filter((r) => r.type.startsWith("long"))) {
      const km = x.planned_distance_km ?? 0;
      const others = wk.planned_km - km;
      const max = Math.max(6, (limit * others) / (1 - limit)) - 0.2;
      if (km <= Math.max(6, wk.planned_km * limit) || km <= max) continue;
      const structure = scaleStructure(x.structure, Math.max(0.5, max / km));
      const t = computeTotals(structure, ctx.targets.zones);
      Object.assign(x, { structure, planned_distance_km: t.distanceKm, distance_estimated_km: t.estimatedKm, planned_duration_min: t.durationMin });
      wk.planned_km = total(runs);
    }
  }
}

function rebuild(ctx: Ctx, b: Built, w: WorkoutDraft): Partial<WorkoutDraft> {
  const d = draft(ctx, b, w.scheduled_date, w.week_number, w.phase);
  return { type: d.type, title: d.title, structure: d.structure, planned_distance_km: d.planned_distance_km, distance_estimated_km: d.distance_estimated_km, planned_duration_min: d.planned_duration_min, difficulty: d.difficulty, is_key: d.is_key, purpose: d.purpose };
}

/** Re-resolve pace targets for an existing structure (pace updates never change structure). */
export function retarget(structure: Segment[], targets: Targets) {
  return { targets, ...computeTotals(structure, targets.zones) };
}

export { eventClass };
