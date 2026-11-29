/**
 * Performance model (deterministic).
 *
 * Fitness is expressed as a "performance index": the oxygen-cost-equivalent of
 * a race effort, computed from the published Daniels & Gilbert (1979) running
 * equations:
 *   oxygen cost  VO2(v) = −4.60 + 0.182258·v + 0.000104·v²        (v in m/min)
 *   sustainable fraction F(t) = 0.8 + 0.1894393·e^(−0.012778·t) + 0.2989558·e^(−0.1932605·t)   (t in min)
 *   index = VO2(v) / F(t)
 * Equivalent race times are found by solving index(d, t) = index for t.
 * Training intensities are Fuel Run's own bands expressed as fractions of the
 * index (they are NOT copied pace tables). Endurance-background adjustments,
 * ranges and confidence are Fuel Run rules documented in docs/FUEL_RUN.md.
 */

export const PERFORMANCE_VERSION = "perf-1";

export function vo2Cost(vMetersPerMin: number): number {
  return -4.6 + 0.182258 * vMetersPerMin + 0.000104 * vMetersPerMin * vMetersPerMin;
}

export function sustainableFraction(minutes: number): number {
  return 0.8 + 0.1894393 * Math.exp(-0.012778 * minutes) + 0.2989558 * Math.exp(-0.1932605 * minutes);
}

/** Performance index for a maximal effort over distanceKm in seconds. */
export function performanceIndex(distanceKm: number, seconds: number): number {
  const min = seconds / 60;
  const v = (distanceKm * 1000) / min;
  return vo2Cost(v) / sustainableFraction(min);
}

/** Equivalent maximal-effort time (s) for a distance at a given index (bisection). */
export function equivalentTime(index: number, distanceKm: number): number {
  let lo = (distanceKm * 1000) / 600 * 60; // 600 m/min (world-class sprint-ish bound)
  let hi = distanceKm * 1200; // 20 min/km
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (performanceIndex(distanceKm, mid) > index) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Velocity (m/min) at which oxygen cost equals fraction × index. */
export function velocityAt(index: number, fraction: number): number {
  const c = -4.6 - index * fraction;
  const a = 0.000104;
  const b = 0.182258;
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
}

/** s/km at a fraction of the index. */
export const paceAtFraction = (index: number, fraction: number) => 60000 / velocityAt(index, fraction);

// ---------------------------------------------------------------------------------------- zones

export const ZONES = ["walk", "recovery", "easy", "long", "steady", "marathon", "half", "tempo", "threshold", "tenk", "fivek", "interval", "rep", "strides", "hill", "race"] as const;
export type Zone = (typeof ZONES)[number];
export interface PaceRange {
  /** faster end, s/km */
  min: number;
  /** slower end, s/km */
  max: number;
}
export type ZonePaces = Partial<Record<Zone, PaceRange>>;

export const ZONE_LABEL: Record<Zone, string> = {
  walk: "Walk",
  recovery: "Recovery",
  easy: "Easy",
  long: "Long run",
  steady: "Steady",
  marathon: "Marathon pace",
  half: "Half-marathon pace",
  tempo: "Tempo",
  threshold: "Threshold",
  tenk: "10K pace",
  fivek: "5K pace",
  interval: "Interval",
  rep: "Repetition",
  strides: "Strides",
  hill: "Hill effort",
  race: "Race pace",
};

/** Fuel Run intensity bands as fractions of the performance index (faster end first). */
const BANDS: Partial<Record<Zone, [number, number]>> = {
  recovery: [0.62, 0.56],
  easy: [0.74, 0.62],
  long: [0.73, 0.62],
  steady: [0.8, 0.75],
  tempo: [0.875, 0.84],
  threshold: [0.89, 0.86],
  interval: [1.0, 0.955],
};

/** Race-pace zones: equivalent race pace ± tolerance. */
const RACE_ZONES: Array<[Zone, number, number]> = [
  ["marathon", 42.195, 0.02],
  ["half", 21.0975, 0.015],
  ["tenk", 10, 0.015],
  ["fivek", 5, 0.015],
  ["rep", 1.609344, 0.02],
];

export type PaceBias = "conservative" | "recommended" | "challenging";
/** Multiplier on pace (s/km): >1 slower. Bounded to responsible ranges. */
export const PACE_BIAS: Record<PaceBias, number> = { conservative: 1.025, recommended: 1, challenging: 0.985 };

const r1 = (v: number) => Math.round(v);

/** Personal pace ranges from a performance index. */
export function pacesFromIndex(index: number, bias: PaceBias = "recommended"): ZonePaces {
  const k = PACE_BIAS[bias];
  const out: ZonePaces = {};
  for (const [z, [fast, slow]] of Object.entries(BANDS) as Array<[Zone, [number, number]]>) {
    out[z] = { min: r1(paceAtFraction(index, fast) * k), max: r1(paceAtFraction(index, slow) * k) };
  }
  for (const [z, d, tol] of RACE_ZONES) {
    const p = (equivalentTime(index, d) / d) * k;
    out[z] = { min: r1(p * (1 - tol)), max: r1(p * (1 + tol)) };
  }
  // Strides: relaxed fast running around mile/repetition pace — effort-led.
  out.strides = { min: r1(out.rep!.min * 0.98), max: r1(out.rep!.max * 1.04) };
  out.hill = { ...out.interval! };
  out.walk = { min: 540, max: 780 };
  return out;
}

/**
 * Broad, conservative ranges when there is no performance benchmark: built
 * around the user's typical easy pace (or a conservative default by ability).
 * Wider ranges signal uncertainty; effort guidance leads.
 */
export function pacesFromEasyPace(easyPace: number): ZonePaces {
  // Treat the stated easy pace as ~68% intensity; derive an index, then widen.
  const v = 60000 / easyPace;
  const index = vo2Cost(v) / 0.68;
  const p = pacesFromIndex(index, "conservative");
  const widen = (r: PaceRange | undefined, f = 0.04): PaceRange | undefined => (r ? { min: r1(r.min * (1 - f / 2)), max: r1(r.max * (1 + f)) } : r);
  for (const z of Object.keys(p) as Zone[]) if (z !== "walk") p[z] = widen(p[z]);
  return p;
}

/** Index implied by an easy pace (low confidence; used only without a benchmark). */
export function indexFromEasyPace(easyPace: number): number {
  return vo2Cost(60000 / easyPace) / 0.68;
}

/** Default typical easy pace by ability when the user isn't sure (deliberately conservative). */
export const DEFAULT_EASY_PACE: Record<string, number> = {
  new: 480, // 8:00/km
  developing: 440,
  recreational: 405,
  intermediate: 370,
  advanced: 335,
  competitive: 300,
};

// ---------------------------------------------------------------------------------------- fitness from benchmarks

export interface Benchmark {
  distance_km: number;
  duration_s: number;
  performed_on: string;
  effort: "race" | "time_trial" | "hard" | "training";
}

export interface FitnessEstimate {
  index: number | null;
  confidence: "high" | "moderate" | "low" | "none";
  basis: { kind: "benchmark" | "easy_pace" | "default" | "none"; benchmark?: Benchmark; ageDays?: number; note: string };
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/**
 * Pick the most informative benchmark. Only all-out efforts (race, time trial,
 * hard effort) count — an easy training run is never treated as maximal.
 * Older results are discounted: fitness is assumed to fade slowly when
 * training has been interrupted.
 */
export function estimateFitness(benchmarks: Benchmark[], today: string, opts: { easyPace?: number | null; interruptedWeeks?: number } = {}): FitnessEstimate {
  const usable = benchmarks
    .filter((b) => b.effort !== "training" && b.distance_km >= 1.5 && b.distance_km <= 50 && b.duration_s > 0)
    .map((b) => {
      const age = Math.max(0, daysBetween(b.performed_on, today));
      let idx = performanceIndex(b.distance_km, b.duration_s);
      if (b.effort === "hard") idx *= 0.985; // likely not fully maximal
      // Discount: none for 8 weeks, then ~1% per month, max 8%.
      const decay = Math.min(0.08, Math.max(0, (age - 56) / 30) * 0.01);
      idx *= 1 - decay;
      if (opts.interruptedWeeks && opts.interruptedWeeks >= 2) idx *= 1 - Math.min(0.1, opts.interruptedWeeks * 0.012);
      // Prefer recent, race-like and mid-distance (5K–half) benchmarks.
      const quality = (b.effort === "hard" ? 0.8 : 1) * (age <= 120 ? 1 : age <= 365 ? 0.7 : 0.4) * (b.distance_km >= 4.5 && b.distance_km <= 22 ? 1 : 0.85);
      return { b, idx, age, quality };
    })
    .filter((x) => x.age <= 730 && x.idx > 15 && x.idx < 85)
    .sort((a, b) => b.quality - a.quality || b.idx - a.idx);

  if (usable.length) {
    const top = usable[0];
    const confidence = top.age <= 120 && top.quality >= 0.95 ? "high" : top.age <= 365 ? "moderate" : "low";
    return {
      index: Math.round(top.idx * 10) / 10,
      confidence,
      basis: { kind: "benchmark", benchmark: top.b, ageDays: top.age, note: `Based on your ${top.b.distance_km} km ${top.b.effort.replace("_", " ")} ${top.age <= 1 ? "today" : `${top.age} days ago`}.` },
    };
  }
  if (opts.easyPace) {
    return { index: Math.round(indexFromEasyPace(opts.easyPace) * 10) / 10, confidence: "low", basis: { kind: "easy_pace", note: "Estimated from your typical easy pace — paces are broad and effort should lead." } };
  }
  return { index: null, confidence: "none", basis: { kind: "none", note: "No recent all-out performance yet — workouts are prescribed by effort." } };
}

// ---------------------------------------------------------------------------------------- race predictions

export interface PredictionContext {
  /** average weekly km over recent weeks */
  weeklyKm: number;
  /** longest run in the last ~6 weeks */
  longestKm: number;
  confidence: FitnessEstimate["confidence"];
  /** distance of the benchmark the index came from */
  benchmarkKm?: number | null;
  terrain?: "road" | "trail" | "track" | "mixed" | "treadmill" | null;
  elevationGainM?: number | null;
}

export interface Prediction {
  distanceKm: number;
  /** central estimate, seconds */
  time: number;
  low: number;
  high: number;
  confidence: "high" | "moderate" | "low";
  notes: string[];
}

export type PredictionResult = Prediction | { distanceKm: number; unsupported: true; reason: string };

/**
 * Finish-time range for a distance. The equivalent-time model assumes training
 * suited to the event; Fuel Run adds an endurance penalty when weekly volume or
 * long-run history is short of what the distance demands, widens ranges for
 * long extrapolations and old/indirect data, and declines to predict when the
 * endurance background can't support an estimate.
 */
export function predictRace(index: number, distanceKm: number, ctx: PredictionContext): PredictionResult {
  const notes: string[] = [];
  if (distanceKm > 50.5) return { distanceKm, unsupported: true, reason: "Ultra-distance finish times depend on terrain, fueling and pacing more than on shorter race results, so Fuel Run doesn't estimate them." };
  const ratio = ctx.benchmarkKm ? distanceKm / ctx.benchmarkKm : 4;
  const needWeekly = distanceKm >= 40 ? 45 : distanceKm >= 28 ? 38 : distanceKm >= 15 ? 28 : distanceKm >= 9 ? 18 : 10;
  const needLong = distanceKm >= 40 ? 28 : distanceKm >= 28 ? 22 : distanceKm >= 15 ? 15 : distanceKm >= 9 ? 9 : 4;
  if (distanceKm >= 40 && (ctx.longestKm < 14 || ctx.weeklyKm < 20)) return { distanceKm, unsupported: true, reason: "Your recent long runs and weekly volume are too short to estimate a marathon-length finish time reliably. Estimates will appear as your endurance builds." };
  if (distanceKm >= 15 && ctx.longestKm < 0.45 * distanceKm && ctx.weeklyKm < needWeekly * 0.5) return { distanceKm, unsupported: true, reason: "Your recent training doesn't yet include runs long enough to estimate this distance reliably." };

  let time = equivalentTime(index, distanceKm);
  // Endurance shortfall penalty (only beyond 10K, where it matters most).
  if (distanceKm > 10.5) {
    const volShort = Math.max(0, (needWeekly - ctx.weeklyKm) / needWeekly);
    const longShort = Math.max(0, (needLong - ctx.longestKm) / needLong);
    const weight = distanceKm >= 40 ? 0.12 : distanceKm >= 20 ? 0.07 : 0.04;
    const pen = weight * (0.6 * volShort + 0.4 * longShort);
    if (pen > 0.005) notes.push("Includes an allowance because recent volume or long runs are below what this distance usually needs.");
    time *= 1 + pen;
  }
  if (ctx.terrain === "trail" || (ctx.elevationGainM ?? 0) > distanceKm * 15) {
    notes.push("Hills or trail terrain usually slow finish times; treat this as a flat-course equivalent.");
  }
  let spread = 0.02 + 0.012 * Math.log2(Math.max(1, ratio));
  if (ctx.confidence === "moderate") spread += 0.015;
  if (ctx.confidence === "low" || ctx.confidence === "none") spread += 0.04;
  if (distanceKm >= 40) spread += 0.015;
  const confidence: Prediction["confidence"] = ctx.confidence === "high" && ratio <= 4.5 ? "high" : ctx.confidence === "low" || ctx.confidence === "none" || ratio > 9 ? "low" : "moderate";
  // Asymmetric: things more often go slower than faster than the model.
  return { distanceKm, time: Math.round(time), low: Math.round(time * (1 - spread * 0.6)), high: Math.round(time * (1 + spread)), confidence, notes };
}

// ---------------------------------------------------------------------------------------- target times

export type TargetChoice = "finish" | "conservative" | "recommended" | "ambitious" | "custom";

/** Realistic improvement over a training block (fraction of time), by ability and weeks. */
export function expectedGain(ability: string, weeks: number, distanceKm: number): number {
  const max: Record<string, number> = { new: 0.06, developing: 0.05, recreational: 0.04, intermediate: 0.03, advanced: 0.02, competitive: 0.015 };
  const g = (max[ability] ?? 0.03) * Math.min(1, weeks / 16);
  return distanceKm >= 40 ? g * 0.8 : g;
}

export function targetOptions(predicted: Prediction, ability: string, weeks: number) {
  const g = expectedGain(ability, weeks, predicted.distanceKm);
  // Tidy targets: 5 s steps under 30 min, 30 s steps above.
  const tidy = (s: number) => {
    const step = s < 1800 ? 5 : 30;
    return Math.round(s / step) * step;
  };
  return {
    conservative: tidy(predicted.time),
    recommended: tidy(predicted.time * (1 - g / 2)),
    ambitious: tidy(predicted.time * (1 - g)),
  };
}

/** Classify a custom target vs. what's realistic. */
export function assessTarget(target: number, predicted: Prediction, ability: string, weeks: number): "realistic" | "ambitious" | "very_ambitious" | "conservative" {
  const o = targetOptions(predicted, ability, weeks);
  if (target >= o.conservative) return "conservative";
  if (target >= o.ambitious) return "realistic";
  if (target >= o.ambitious * 0.97) return "ambitious";
  return "very_ambitious";
}
