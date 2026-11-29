/**
 * Event catalogue, goal types and the runner assessment (deterministic).
 * Volume figures are Fuel Run's own conservative planning targets informed by
 * common endurance-coaching practice; they are not taken from any proprietary plan.
 */
import type { Ability } from "./workouts";

export const DISTANCES = [
  { key: "mile", label: "1 Mile", km: 1.609344 },
  { key: "5k", label: "5K", km: 5 },
  { key: "10k", label: "10K", km: 10 },
  { key: "15k", label: "15K", km: 15 },
  { key: "10mi", label: "10 Miles", km: 16.09344 },
  { key: "half", label: "Half Marathon", km: 21.0975 },
  { key: "30k", label: "30K", km: 30 },
  { key: "marathon", label: "Marathon", km: 42.195 },
  { key: "50k", label: "50K", km: 50 },
  { key: "50mi", label: "50 Miles", km: 80.4672 },
  { key: "100k", label: "100K", km: 100 },
  { key: "100mi", label: "100 Miles", km: 160.9344 },
] as const;
export type DistanceKey = (typeof DISTANCES)[number]["key"] | "custom";

export function distanceLabel(km: number, key?: string | null): string {
  const d = DISTANCES.find((x) => x.key === key) ?? DISTANCES.find((x) => Math.abs(x.km - km) < 0.05);
  return d ? d.label : `${Math.round(km * 10) / 10} km`;
}

/** Nearest catalogue event for planning purposes. */
export function eventClass(km: number): DistanceKey {
  let best: (typeof DISTANCES)[number] = DISTANCES[0];
  for (const d of DISTANCES) if (Math.abs(Math.log(d.km / km)) < Math.abs(Math.log(best.km / km))) best = d;
  return best.key;
}

const A = (a: Ability) => ["new", "developing", "recreational", "intermediate", "advanced", "competitive"].indexOf(a);

interface EventProfile {
  /** peak weekly km at "recommended" volume, by ability (null = not supported) */
  peak: Array<number | null>;
  /** peak long run km [min, max] */
  long: [number, number];
  /** longest single run duration cap, minutes */
  longCapMin: number;
  /** minimum plan weeks by ability (null = not supported at all) */
  minWeeks: Array<number | null>;
  idealWeeks: number;
  taperWeeks: number;
  /** minimum current base to start: weekly km, longest run km */
  base: { weekly: number; long: number };
}

export const EVENT: Record<Exclude<DistanceKey, "custom">, EventProfile> = {
  mile: { peak: [18, 24, 30, 42, 55, 75], long: [8, 14], longCapMin: 80, minWeeks: [6, 6, 6, 6, 6, 6], idealWeeks: 8, taperWeeks: 1, base: { weekly: 0, long: 0 } },
  "5k": { peak: [20, 25, 32, 45, 60, 80], long: [8, 14], longCapMin: 90, minWeeks: [8, 6, 6, 6, 6, 6], idealWeeks: 10, taperWeeks: 1, base: { weekly: 0, long: 0 } },
  "10k": { peak: [22, 28, 36, 50, 65, 85], long: [10, 18], longCapMin: 105, minWeeks: [12, 8, 8, 8, 8, 8], idealWeeks: 12, taperWeeks: 1, base: { weekly: 5, long: 3 } },
  "15k": { peak: [26, 32, 40, 55, 70, 90], long: [14, 21], longCapMin: 120, minWeeks: [16, 10, 10, 10, 8, 8], idealWeeks: 12, taperWeeks: 1, base: { weekly: 10, long: 5 } },
  "10mi": { peak: [26, 32, 40, 55, 70, 90], long: [15, 22], longCapMin: 125, minWeeks: [16, 10, 10, 10, 8, 8], idealWeeks: 12, taperWeeks: 1, base: { weekly: 10, long: 5 } },
  half: { peak: [28, 34, 42, 58, 75, 95], long: [16, 22], longCapMin: 140, minWeeks: [20, 12, 12, 10, 10, 8], idealWeeks: 14, taperWeeks: 2, base: { weekly: 12, long: 6 } },
  "30k": { peak: [null, 40, 48, 62, 80, 100], long: [22, 28], longCapMin: 165, minWeeks: [null, 16, 14, 12, 12, 10], idealWeeks: 16, taperWeeks: 2, base: { weekly: 20, long: 10 } },
  marathon: { peak: [null, 42, 52, 68, 88, 110], long: [26, 32], longCapMin: 195, minWeeks: [null, 20, 16, 14, 12, 12], idealWeeks: 18, taperWeeks: 3, base: { weekly: 25, long: 13 } },
  "50k": { peak: [null, null, 58, 75, 95, 120], long: [30, 38], longCapMin: 240, minWeeks: [null, null, 18, 16, 14, 14], idealWeeks: 20, taperWeeks: 3, base: { weekly: 35, long: 18 } },
  "50mi": { peak: [null, null, null, 85, 105, 130], long: [35, 45], longCapMin: 300, minWeeks: [null, null, null, 20, 18, 16], idealWeeks: 24, taperWeeks: 3, base: { weekly: 50, long: 25 } },
  "100k": { peak: [null, null, null, 88, 110, 135], long: [38, 48], longCapMin: 330, minWeeks: [null, null, null, 22, 20, 18], idealWeeks: 24, taperWeeks: 3, base: { weekly: 55, long: 28 } },
  "100mi": { peak: [null, null, null, null, 115, 140], long: [42, 50], longCapMin: 360, minWeeks: [null, null, null, null, 24, 20], idealWeeks: 28, taperWeeks: 3, base: { weekly: 65, long: 32 } },
};

export function eventProfile(km: number): EventProfile {
  const key = eventClass(km);
  return EVENT[key === "custom" ? "half" : key];
}

export const peakFor = (km: number, ability: Ability) => eventProfile(km).peak[A(ability)];
export const minWeeksFor = (km: number, ability: Ability) => eventProfile(km).minWeeks[A(ability)];

// ---------------------------------------------------------------------------------------- goals

export const GOAL_TYPES = ["race", "start", "return", "speed", "endurance", "mileage", "maintain", "base", "offseason", "fitness", "custom"] as const;
export type GoalType = (typeof GOAL_TYPES)[number];

export const GOAL_INFO: Record<GoalType, { label: string; description: string; defaultWeeks: number }> = {
  race: { label: "Train for a race", description: "A plan built around your race date", defaultWeeks: 12 },
  start: { label: "Start running", description: "Run/walk to 30 minutes of continuous running", defaultWeeks: 10 },
  return: { label: "Return to running", description: "A graded comeback after time off", defaultWeeks: 8 },
  speed: { label: "Improve my speed", description: "Faster 5K and short-distance running", defaultWeeks: 10 },
  endurance: { label: "Build endurance", description: "Longer runs and a stronger aerobic base", defaultWeeks: 12 },
  mileage: { label: "Increase weekly mileage", description: "Grow volume gradually and safely", defaultWeeks: 12 },
  maintain: { label: "Maintain my fitness", description: "Keep consistent without building", defaultWeeks: 8 },
  base: { label: "Base building", description: "Easy volume, strides and hills before a race block", defaultWeeks: 8 },
  offseason: { label: "Off-season", description: "Lighter, varied running to recharge", defaultWeeks: 6 },
  fitness: { label: "Improve general fitness", description: "Regular, enjoyable running for health", defaultWeeks: 8 },
  custom: { label: "Custom running challenge", description: "Prepare for a distance or time goal you define", defaultWeeks: 12 },
};

// ---------------------------------------------------------------------------------------- assessment

export type Experience = "never" | "recent" | "months" | "years" | "experienced" | "competitive";

export interface AssessmentInput {
  experience: Experience;
  runsPerWeek: number;
  weeklyKm: number;
  peakWeeklyKm?: number | null;
  consistentWeeks?: number | null;
  longestKm: number;
  /** weeks since running regularly (0 = currently running) */
  weeksOff?: number | null;
  /** best recent performance index if any */
  index?: number | null;
  age?: number | null;
  injured?: boolean;
  returningFromInjury?: boolean;
  usesRunWalk?: boolean;
  /** formats a distance in the user's units for the explanation text */
  fmtKm?: (km: number) => string;
}

export interface Assessment {
  ability: Ability;
  score: number;
  returning: boolean;
  reasons: string[];
  version: string;
}

export const ASSESSMENT_VERSION = "assess-1";

/**
 * Descriptive training category (never a judgement of worth). Several signals
 * are combined; pace alone never decides it. Recent interruptions and pain push
 * towards a more conservative starting point.
 */
export function assessRunner(i: AssessmentInput): Assessment {
  const reasons: string[] = [];
  const expScore: Record<Experience, number> = { never: 0, recent: 1, months: 2, years: 3, experienced: 4, competitive: 5 };
  const vol = i.weeklyKm < 5 ? 0 : i.weeklyKm < 15 ? 1 : i.weeklyKm < 30 ? 2 : i.weeklyKm < 50 ? 3 : i.weeklyKm < 75 ? 4 : 5;
  const freq = i.runsPerWeek <= 1 ? 0 : i.runsPerWeek === 2 ? 1 : i.runsPerWeek === 3 ? 2 : i.runsPerWeek === 4 ? 3 : i.runsPerWeek <= 6 ? 4 : 5;
  const long = i.longestKm < 3 ? 0 : i.longestKm < 8 ? 1 : i.longestKm < 14 ? 2 : i.longestKm < 20 ? 3 : i.longestKm < 28 ? 4 : 5;
  const perf = i.index ? (i.index < 30 ? 1 : i.index < 38 ? 2 : i.index < 45 ? 3 : i.index < 53 ? 4 : 5) : null;
  const parts = [expScore[i.experience] * 1.2, vol * 1.3, freq, long];
  if (perf !== null) parts.push(perf * 0.8);
  let score = parts.reduce((a, b) => a + b, 0) / (perf !== null ? 5.3 : 4.5);

  const fmt = i.fmtKm ?? ((km: number) => `${Math.round(km)} km`);
  reasons.push(`${i.runsPerWeek} run${i.runsPerWeek === 1 ? "" : "s"} and about ${fmt(i.weeklyKm)} a week recently`);
  if (i.longestKm > 0) reasons.push(`longest recent run about ${fmt(i.longestKm)}`);
  if (perf !== null) reasons.push("a recent all-out performance");

  const weeksOff = i.weeksOff ?? 0;
  const returning = weeksOff >= 3 || Boolean(i.returningFromInjury);
  if (weeksOff >= 3) {
    score -= Math.min(2, weeksOff / 6);
    reasons.push(`${weeksOff} weeks since running regularly — starting conservatively`);
  }
  if (i.injured) {
    score -= 0.8;
    reasons.push("current pain or injury — keeping things conservative");
  } else if (i.returningFromInjury) {
    score -= 0.5;
    reasons.push("recent return from injury");
  }
  if ((i.consistentWeeks ?? 8) < 4 && i.experience !== "never") {
    score -= 0.4;
    reasons.push("only a few consistent weeks recently");
  }
  // Capacity guardrails: low current volume caps the category regardless of experience/pace.
  let cap = 5;
  if (i.weeklyKm < 12) cap = 1;
  else if (i.weeklyKm < 22) cap = 2;
  else if (i.weeklyKm < 35) cap = 3;
  else if (i.weeklyKm < 55) cap = 4;
  if (i.experience === "never" || (i.usesRunWalk && i.weeklyKm < 10)) cap = Math.min(cap, 0);
  const idx = Math.max(0, Math.min(cap, Math.round(score)));
  const ability = (["new", "developing", "recreational", "intermediate", "advanced", "competitive"] as Ability[])[idx];
  return { ability, score: Math.round(score * 100) / 100, returning, reasons, version: ASSESSMENT_VERSION };
}

export const ABILITY_INFO: Record<Ability, { label: string; text: string }> = {
  new: { label: "New runner", text: "We'll build the running habit with run/walk sessions and plenty of recovery." },
  developing: { label: "Developing runner", text: "Mostly easy running with gentle introductions to faster work." },
  recreational: { label: "Recreational runner", text: "A steady base with one focused quality session most weeks." },
  intermediate: { label: "Intermediate runner", text: "Two quality sessions most weeks, built around a progressing long run." },
  advanced: { label: "Advanced runner", text: "Higher volume with structured threshold, interval and race-specific work." },
  competitive: { label: "Competitive runner", text: "High volume and demanding sessions with careful recovery." },
};
