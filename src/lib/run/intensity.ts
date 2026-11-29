/**
 * Heart-rate zones and perceived effort (deterministic).
 *
 * Zone systems are never mixed: each set of zones carries its method label.
 *  - max:    % of maximum heart rate (5 zones: 50–60, 60–70, 70–80, 80–90, 90–100%)
 *  - hrr:    heart-rate reserve (Karvonen): rest + % × (max − rest), same bands
 *  - lthr:   % of lactate-threshold heart rate (<85, 85–89, 90–94, 95–99, 100–106%)
 *  - custom: the user's own zone boundaries
 * An unmeasured maximum is estimated with Tanaka et al. (2001): 208 − 0.7 × age,
 * and labelled as an estimate (individual error is often ±10 bpm or more).
 */
import type { Zone } from "./performance";

export type HrMethod = "max" | "hrr" | "lthr" | "custom";
export interface HrSettings {
  method?: HrMethod | null;
  resting?: number | null;
  max?: number | null;
  maxMeasured?: boolean;
  threshold?: number | null;
  /** custom upper bounds for Z1..Z5 */
  custom?: number[] | null;
}

export interface HrZone {
  zone: 1 | 2 | 3 | 4 | 5;
  low: number;
  high: number;
}
export interface HrZones {
  method: HrMethod;
  label: string;
  estimated: boolean;
  zones: HrZone[];
}

export const HR_METHOD_LABEL: Record<HrMethod, string> = {
  max: "% of maximum heart rate",
  hrr: "Heart-rate reserve (Karvonen)",
  lthr: "% of threshold heart rate",
  custom: "Your own zones",
};

export function estimateMaxHr(age: number | null | undefined): number | null {
  if (!age || age < 10 || age > 100) return null;
  return Math.round(208 - 0.7 * age);
}

const BANDS = [0.5, 0.6, 0.7, 0.8, 0.9, 1.0];
const LT_BANDS = [0.75, 0.85, 0.9, 0.95, 1.0, 1.06];

/** Build zones from settings; returns null when the needed numbers are missing. */
export function hrZones(s: HrSettings, age?: number | null): HrZones | null {
  const method: HrMethod = s.method ?? (s.threshold ? "lthr" : s.resting && (s.max || age) ? "hrr" : "max");
  const z = (bounds: number[]): HrZone[] =>
    [1, 2, 3, 4, 5].map((i) => ({ zone: i as HrZone["zone"], low: Math.round(bounds[i - 1]), high: Math.round(bounds[i]) - (i < 5 ? 1 : 0) }));
  if (method === "custom") {
    const c = (s.custom ?? []).filter((x) => Number.isFinite(x));
    if (c.length !== 5 || c.some((v, i) => i > 0 && v <= c[i - 1])) return null;
    const lows = [Math.round(c[0] * 0.8), c[0] + 1, c[1] + 1, c[2] + 1, c[3] + 1];
    return { method, label: HR_METHOD_LABEL.custom, estimated: false, zones: [1, 2, 3, 4, 5].map((i) => ({ zone: i as HrZone["zone"], low: lows[i - 1], high: c[i - 1] })) };
  }
  if (method === "lthr") {
    if (!s.threshold) return null;
    return { method, label: HR_METHOD_LABEL.lthr, estimated: false, zones: z(LT_BANDS.map((b) => b * s.threshold!)) };
  }
  const max = s.max ?? estimateMaxHr(age);
  if (!max) return null;
  const estimated = !s.max || s.maxMeasured === false;
  if (method === "hrr") {
    if (!s.resting || s.resting >= max) return null;
    return { method, label: HR_METHOD_LABEL.hrr, estimated, zones: z(BANDS.map((b) => s.resting! + b * (max - s.resting!))) };
  }
  return { method: "max", label: HR_METHOD_LABEL.max, estimated, zones: z(BANDS.map((b) => b * max)) };
}

/** Which HR zone(s) suit each training zone. */
export const ZONE_HR: Partial<Record<Zone, [number, number]>> = {
  walk: [1, 1],
  recovery: [1, 2],
  easy: [2, 2],
  long: [2, 2],
  steady: [3, 3],
  marathon: [3, 3],
  half: [3, 4],
  tempo: [4, 4],
  threshold: [4, 4],
  tenk: [4, 5],
  fivek: [5, 5],
  interval: [5, 5],
  hill: [4, 5],
};

export function hrRangeFor(zone: Zone, zones: HrZones | null): { low: number; high: number; label: string } | null {
  const z = ZONE_HR[zone];
  if (!z || !zones) return null;
  const a = zones.zones[z[0] - 1];
  const b = zones.zones[z[1] - 1];
  return { low: a.low, high: b.high, label: z[0] === z[1] ? `Zone ${z[0]}` : `Zones ${z[0]}–${z[1]}` };
}

// ---------------------------------------------------------------------------------------- perceived effort

export const RPE_SCALE: Array<{ value: number; label: string; text: string }> = [
  { value: 1, label: "Very light", text: "Barely moving — easy walking" },
  { value: 2, label: "Light", text: "Relaxed, could go all day" },
  { value: 3, label: "Easy", text: "Comfortable, full sentences" },
  { value: 4, label: "Easy–moderate", text: "Conversational, breathing a bit deeper" },
  { value: 5, label: "Moderate", text: "Controlled but purposeful; short sentences" },
  { value: 6, label: "Moderately hard", text: "Steady push; a few words at a time" },
  { value: 7, label: "Hard", text: "Challenging, sustained; speaking is difficult" },
  { value: 8, label: "Very hard", text: "Demanding; only a word or two" },
  { value: 9, label: "Extremely hard", text: "Near your limit; can only hold briefly" },
  { value: 10, label: "Maximal", text: "All-out effort" },
];

export const ZONE_RPE: Record<Zone, [number, number]> = {
  walk: [1, 2],
  recovery: [2, 3],
  easy: [3, 4],
  long: [3, 5],
  steady: [5, 6],
  marathon: [5, 6],
  half: [6, 7],
  tempo: [6, 7],
  threshold: [7, 7],
  tenk: [7, 8],
  fivek: [8, 8],
  interval: [8, 9],
  rep: [8, 9],
  strides: [7, 8],
  hill: [7, 8],
  race: [7, 9],
};

export const ZONE_FEEL: Record<Zone, string> = {
  walk: "Brisk, relaxed walking.",
  recovery: "Very relaxed — slower than feels necessary.",
  easy: "Comfortable and conversational.",
  long: "Conversational and patient; settle in.",
  steady: "Purposeful but controlled; short sentences.",
  marathon: "Smooth and sustainable for hours.",
  half: "Comfortably hard; rhythmic breathing.",
  tempo: "Comfortably hard; a few words at a time.",
  threshold: "Hard but controlled — sustainable for about an hour in a race.",
  tenk: "Hard; the effort you could hold for a 10K race.",
  fivek: "Very hard but even; your 5K race effort.",
  interval: "Very hard, controlled; strong rhythm.",
  rep: "Fast and relaxed; focus on form.",
  strides: "Quick, smooth acceleration — not a sprint.",
  hill: "Strong effort up the hill; ignore pace.",
  race: "Race effort — follow your pacing plan.",
};

export function rpeText(zone: Zone): string {
  const [a, b] = ZONE_RPE[zone];
  return a === b ? `${a}/10` : `${a}–${b}/10`;
}
