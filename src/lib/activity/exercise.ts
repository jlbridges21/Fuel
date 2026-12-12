/**
 * Deterministic exercise energy estimation (no AI).
 *
 * Methods:
 *  - Running by distance: gross ≈ 1.0 kcal per kg per km; net active energy =
 *    gross − resting energy during the run (1 MET = 1 kcal/kg/h).
 *  - Everything else: net MET method,
 *      net kcal/min = max(0, MET − 1) × 3.5 × kg ÷ 200
 *    using Compendium-of-Physical-Activities-style reference METs.
 * Only one method is used per workout. Results are net (above resting) estimates.
 */

export const ACTIVITIES = ["running", "walking", "strength", "cycling", "swimming", "hiking", "hiit", "elliptical", "rowing", "sports", "other"] as const;
export type Activity = (typeof ACTIVITIES)[number];
export type Intensity = "light" | "moderate" | "vigorous";

export const ACTIVITY_LABEL: Record<Activity, string> = {
  running: "Running",
  walking: "Walking",
  strength: "Strength Training",
  cycling: "Cycling",
  swimming: "Swimming",
  hiking: "Hiking",
  hiit: "HIIT",
  elliptical: "Elliptical",
  rowing: "Rowing",
  sports: "Sports",
  other: "Other",
};

/** Reference MET values by intensity (light / moderate / vigorous). */
export const MET_TABLE: Record<Activity, Record<Intensity, number>> = {
  running: { light: 7.0, moderate: 9.8, vigorous: 11.5 },
  walking: { light: 2.8, moderate: 3.5, vigorous: 4.3 },
  strength: { light: 3.5, moderate: 5.0, vigorous: 6.0 },
  cycling: { light: 5.8, moderate: 7.5, vigorous: 10.0 },
  swimming: { light: 5.8, moderate: 7.0, vigorous: 9.8 },
  hiking: { light: 5.3, moderate: 6.0, vigorous: 7.8 },
  hiit: { light: 6.0, moderate: 8.0, vigorous: 10.0 },
  elliptical: { light: 4.6, moderate: 5.0, vigorous: 7.5 },
  rowing: { light: 4.8, moderate: 7.0, vigorous: 8.5 },
  sports: { light: 6.0, moderate: 7.0, vigorous: 8.0 },
  other: { light: 3.5, moderate: 4.5, vigorous: 6.0 },
};

/** Which inputs the form should show for each activity. */
export const ACTIVITY_FIELDS: Record<Activity, { distance: boolean; distanceRequired?: boolean; duration: boolean; intensity: boolean; pace?: boolean }> = {
  running: { distance: true, duration: true, intensity: false, pace: true },
  walking: { distance: true, duration: true, intensity: true },
  strength: { distance: false, duration: true, intensity: true },
  cycling: { distance: true, duration: true, intensity: true },
  swimming: { distance: true, duration: true, intensity: true },
  hiking: { distance: true, duration: true, intensity: true },
  hiit: { distance: false, duration: true, intensity: true },
  elliptical: { distance: false, duration: true, intensity: true },
  rowing: { distance: true, duration: true, intensity: true },
  sports: { distance: false, duration: true, intensity: true },
  other: { distance: false, duration: true, intensity: true },
};

export const ESTIMATE_VERSION = "ex-1";

export interface EstimateInput {
  activity: Activity;
  weightKg: number | null;
  durationMin?: number | null;
  distanceKm?: number | null;
  intensity?: Intensity | null;
}

export interface Estimate {
  kcal: number;
  low: number;
  high: number;
  method: "running_distance" | "walking_speed" | "cycling_speed" | "met_duration";
  met: number | null;
  weightKg: number;
  durationMin: number | null;
  version: string;
  label: string;
}

const netMetKcal = (met: number, kg: number, min: number) => (Math.max(0, met - 1) * 3.5 * kg * min) / 200;

function cyclingMet(kmh: number): number {
  if (kmh < 16) return 5.8;
  if (kmh < 19) return 6.8;
  if (kmh < 22) return 8.0;
  if (kmh < 25.5) return 10.0;
  return 12.0;
}

function walkingMet(kmh: number): number {
  if (kmh < 4.0) return 2.8;
  if (kmh < 5.6) return 3.5;
  if (kmh < 6.4) return 4.3;
  return 5.0;
}

/** Returns null when an estimate isn't possible (no body weight or not enough inputs). */
export function estimateWorkout(i: EstimateInput): Estimate | null {
  const kg = i.weightKg;
  if (!kg || kg < 25 || kg > 400) return null;
  const dur = i.durationMin && i.durationMin > 0 ? i.durationMin : null;
  const dist = i.distanceKm && i.distanceKm > 0 ? i.distanceKm : null;
  const intensity = i.intensity ?? "moderate";
  let kcal: number;
  let method: Estimate["method"] = "met_duration";
  let met: number | null = null;
  let label: string;

  if (i.activity === "running" && dist) {
    // Assume ~6:00 min/km if no duration, only to subtract resting energy.
    const hours = dur ? dur / 60 : dist / 10;
    kcal = Math.max(0, dist * kg * 1.0 - kg * hours);
    method = "running_distance";
    label = "Estimated from distance and body weight";
  } else if (i.activity === "walking" && dist) {
    const minutes = dur ?? (dist / 5) * 60; // ~5 km/h if no duration
    met = walkingMet(dist / (minutes / 60));
    kcal = netMetKcal(met, kg, minutes);
    method = "walking_speed";
    label = dur ? "Estimated from pace and body weight" : "Estimated from distance (typical walking pace)";
  } else if (i.activity === "cycling" && dist && dur) {
    met = cyclingMet(dist / (dur / 60));
    kcal = netMetKcal(met, kg, dur);
    method = "cycling_speed";
    label = "Estimated from speed and body weight";
  } else if (dur) {
    met = MET_TABLE[i.activity][intensity];
    kcal = netMetKcal(met, kg, dur);
    label = "Estimated from duration and intensity";
  } else {
    return null;
  }
  const rounded = Math.round(kcal / 5) * 5;
  return {
    kcal: rounded,
    low: Math.round((kcal * 0.8) / 5) * 5,
    high: Math.round((kcal * 1.2) / 5) * 5,
    method,
    met,
    weightKg: kg,
    durationMin: dur,
    version: ESTIMATE_VERSION,
    label,
  };
}

/** Running pace helpers. */
export function paceToMinPerKm(minPerUnit: number, unit: "mi" | "km"): number {
  return unit === "mi" ? minPerUnit / 1.609344 : minPerUnit;
}

const TYPE_MAP: Array<[RegExp, Activity]> = [
  [/run/i, "running"],
  [/walk/i, "walking"],
  [/hik/i, "hiking"],
  [/cycl|bik|ride/i, "cycling"],
  [/swim/i, "swimming"],
  [/strength|weight|lift/i, "strength"],
  [/hiit|interval/i, "hiit"],
  [/ellipt/i, "elliptical"],
  [/row/i, "rowing"],
  [/tennis|soccer|basket|golf|pickle|sport/i, "sports"],
];

/** Map a provider's activity name ("running", "HKWorkoutActivityTypeRunning", "Outdoor Run") to Point & Eat's types. */
export function activityFromName(name: string | null | undefined): Activity {
  return TYPE_MAP.find(([re]) => re.test(name ?? ""))?.[1] ?? "other";
}
