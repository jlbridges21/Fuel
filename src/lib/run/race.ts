/**
 * Race preparation (deterministic): pacing strategies with split tables,
 * evidence-informed general fueling/hydration guidance, and checklist defaults.
 * General guidance only — not individualised medical nutrition therapy.
 */
import { KM_PER_MI } from "./units";

export type PacingStrategy = "even" | "conservative" | "negative" | "effort";

export const STRATEGY_INFO: Record<PacingStrategy, { label: string; text: string }> = {
  even: { label: "Even pacing", text: "Hold the same pace throughout. Usually the most efficient on a flat course." },
  conservative: { label: "Conservative start", text: "Start slightly slower for the first quarter, settle to goal pace, then finish with what's left." },
  negative: { label: "Negative split", text: "Run the second half a little faster than the first. Rewarding but needs discipline early." },
  effort: { label: "Effort-based", text: "For hills or trails: hold steady effort, let pace slow on climbs and recover on descents." },
};

export interface Split {
  index: number;
  label: string;
  distanceKm: number;
  pace: number; // s/km
  splitS: number;
  cumulativeS: number;
}

/**
 * Split table whose total equals the target exactly. Segment multipliers by
 * strategy are normalised so the distance-weighted pace matches the target.
 */
export function pacingPlan(distanceKm: number, targetS: number, strategy: PacingStrategy, unit: "km" | "mi"): Split[] {
  const unitKm = unit === "mi" ? KM_PER_MI : 1;
  const n = Math.ceil(distanceKm / unitKm - 1e-9);
  const segs: Array<{ km: number; mult: number }> = [];
  for (let i = 0; i < n; i++) {
    const km = Math.min(unitKm, distanceKm - i * unitKm);
    const mid = (i * unitKm + km / 2) / distanceKm; // fraction of race at segment midpoint
    let mult = 1;
    if (strategy === "conservative") mult = mid < 0.25 ? 1.02 : mid > 0.85 ? 0.99 : 1;
    if (strategy === "negative") mult = mid < 0.5 ? 1.012 : 0.988;
    segs.push({ km, mult });
  }
  const base = targetS / segs.reduce((s, x) => s + x.km * x.mult, 0);
  let cum = 0;
  const out = segs.map((s, i) => {
    const pace = base * s.mult;
    const splitS = pace * s.km;
    cum += splitS;
    return { index: i + 1, label: s.km < unitKm - 1e-6 ? `Final ${unit === "mi" ? `${Math.round((s.km / unitKm) * 100) / 100} mi` : `${Math.round(s.km * 1000)} m`}` : `${unit === "mi" ? "Mile" : "Km"} ${i + 1}`, distanceKm: s.km, pace: Math.round(pace), splitS: Math.round(splitS), cumulativeS: Math.round(cum) };
  });
  // Rounding: make the final cumulative time exactly the target.
  if (out.length) out[out.length - 1].cumulativeS = Math.round(targetS);
  return out;
}

export interface FuelingGuidance {
  durationMin: number;
  preRace: string[];
  during: string[];
  hydration: string[];
  after: string[];
  carbsPerHour: [number, number] | null;
  note: string;
}

/** General guidance scaled by expected duration (and body weight when known). */
export function fuelingGuidance(expectedMin: number, weightKg: number | null): FuelingGuidance {
  const pre: string[] = ["Eat a familiar, carbohydrate-based meal 2–4 hours before the start; keep fat and fibre modest.", "Nothing new on race day — use foods you've practised with in training."];
  if (weightKg && expectedMin >= 60) pre.push(`A typical pre-race meal provides roughly ${Math.round(weightKg * 1)}–${Math.round(weightKg * 3)} g of carbohydrate (about 1–3 g per kg) — choose what your stomach tolerates.`);
  if (expectedMin >= 90) pre.push("For races longer than about 90 minutes, many runners eat more carbohydrate than usual for 1–2 days beforehand. Only do this if it suits you and you've tried it before a long run.");
  let during: string[];
  let cph: [number, number] | null = null;
  if (expectedMin < 60) during = ["Under an hour, you don't need to eat during the race. A sip of water at an aid station is fine if it's warm."];
  else if (expectedMin < 150) {
    cph = [30, 60];
    during = ["Aim for about 30–60 g of carbohydrate per hour (e.g. a gel every 30–45 minutes), starting around 30–45 minutes in.", "Practise exactly this on your long runs."];
  } else {
    cph = [60, 90];
    during = ["Aim for about 60–90 g of carbohydrate per hour if your gut is trained for it; start early and take small amounts regularly.", "Products combining glucose and fructose are typically better tolerated at higher intakes.", "Build up to this intake gradually across your long runs."];
  }
  const hydration = expectedMin < 60
    ? ["Start well hydrated; drink normally the day before.", "Drink to thirst — don't force fluids."]
    : ["Drink to thirst; for most runners that's roughly 400–800 ml per hour, less in cool weather.", "Don't overdrink: gaining weight during a race is a sign of drinking too much, which can be dangerous (hyponatraemia).", "In heat or if you sweat heavily, include sodium (sports drink or electrolyte tabs)."];
  const after = ["Within an hour or two, have a meal or snack with carbohydrate and about 20–30 g of protein.", "Rehydrate gradually and keep sipping through the afternoon."];
  return { durationMin: Math.round(expectedMin), preRace: pre, during, hydration, after, carbsPerHour: cph, note: "General guidance for healthy adults. If you have a medical condition (e.g. diabetes) or specific dietary needs, follow your clinician's or dietitian's advice." };
}

export const CHECKLIST_DEFAULTS: Array<{ category: string; items: string[] }> = [
  { category: "Registration", items: ["Confirm start time and wave", "Collect bib / packet", "Read the course map and aid-station locations"] },
  { category: "Shoes & clothing", items: ["Race shoes (worn in, not new)", "Race outfit tested on a long run", "Weather layer / throwaway top", "Socks and anti-chafe"] },
  { category: "Bib & timing", items: ["Bib pinned", "Timing chip attached"] },
  { category: "Travel", items: ["Plan transport and parking", "Set two alarms"] },
  { category: "Weather", items: ["Check the forecast the day before", "Sunscreen / cap / gloves as needed"] },
  { category: "Fueling", items: ["Pre-race breakfast ready", "Gels or race fuel packed", "Water bottle for before the start"] },
  { category: "Devices", items: ["Watch charged", "Phone charged", "Headphones (if allowed)"] },
  { category: "Recovery", items: ["Post-race snack and drink", "Dry clothes for after"] },
];

/** Race-day timeline relative to start time. */
export function raceDayTimeline(expectedMin: number): Array<{ offsetMin: number; text: string }> {
  return [
    { offsetMin: -180, text: "Wake up, drink some water" },
    { offsetMin: -165, text: "Pre-race breakfast (familiar foods)" },
    { offsetMin: -90, text: "Leave for the start with plenty of buffer" },
    { offsetMin: -45, text: "Bathroom stop; drop bag" },
    { offsetMin: -25, text: expectedMin >= 120 ? "Gentle 5-minute jog and mobility" : "10–15 min easy jog, a few strides" },
    { offsetMin: -10, text: "Into your corral; start relaxed" },
    { offsetMin: 0, text: "Start — first km/mile controlled" },
  ];
}

/** Recommended easy/recovery days after a race (rule of thumb ≈ 1 easy day per 3–5 km raced, capped). */
export function recoveryDays(distanceKm: number, effort: "race" | "controlled" | "training" = "race"): number {
  const base = effort === "race" ? distanceKm / 3 : effort === "controlled" ? distanceKm / 5 : distanceKm / 8;
  return Math.max(2, Math.min(28, Math.round(base)));
}
