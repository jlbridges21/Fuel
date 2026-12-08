/**
 * Personal accuracy: learn from how a user corrects AI estimates, and turn the
 * AI's confidence score into what the meal screen shows. Pure functions, no I/O.
 *
 * Each AI-logged meal stores its raw AI calorie estimate (before any personal
 * adjustment and before the portion-eaten multiplier) in ai_meta.ai_calories.
 * Comparing that with the meal's final calories (also before the portion
 * multiplier, so "I only ate half" never counts as an estimation error) shows
 * how far off the AI tends to be for this person and this kind of meal.
 */

export interface PastMeal {
  name: string;
  /** Raw AI estimate for the whole meal, before personal adjustment or portion. */
  aiCalories: number;
  /** Final calories for the whole meal, before the portion multiplier. */
  finalCalories: number;
}

export interface PersonalAdjustment {
  /** Multiply the AI's estimate by this. */
  factor: number;
  /** How many similar past meals the adjustment is based on. */
  basedOn: number;
  /** How many of those were corrected by the user. */
  corrections: number;
}

/** Ratio change below this is treated as "accepted as estimated". */
const CORRECTED = 0.1;
/** Smallest adjustment worth applying. */
const MIN_EFFECT = 0.08;
const MIN_CORRECTIONS = 2;
const FACTOR_MIN = 0.6;
const FACTOR_MAX = 1.6;
const SIMILAR = 0.5;

const STOP = new Set(["with", "and", "the", "of", "on", "in", "a", "an", "side", "plus", "some", "my", "for", "w", "style", "meal", "plate", "bowl"]);

/** Meaningful words in a meal name, lowercased and singularised ("Chicken Bowls with Rice" → chicken, rice). */
export function nameTokens(name: string): Set<string> {
  const out = new Set<string>();
  for (const raw of name.toLowerCase().split(/[^a-z]+/)) {
    if (raw.length < 3) continue;
    const word = raw.length > 4 && /(ches|shes|xes|oes)$/.test(raw) ? raw.slice(0, -2) : raw.length > 3 && raw.endsWith("s") && !raw.endsWith("ss") ? raw.slice(0, -1) : raw;
    if (!STOP.has(word)) out.add(word);
  }
  return out;
}

/** Jaccard similarity of two meal names (0–1). Generic words like "bowl" are ignored. */
export function nameSimilarity(a: string, b: string): number {
  const x = nameTokens(a);
  const y = nameTokens(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const t of x) if (y.has(t)) both++;
  return both / (x.size + y.size - both);
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * The adjustment to apply to a new AI estimate for `name`, or null. Needs at
 * least two corrected similar meals; uses the median over ALL similar meals
 * (accepted ones count as 1.0), so one-off corrections don't move estimates.
 */
export function personalAdjustment(name: string, history: PastMeal[]): PersonalAdjustment | null {
  const similar = history.filter((h) => h.aiCalories > 0 && h.finalCalories > 0 && nameSimilarity(name, h.name) >= SIMILAR);
  if (!similar.length) return null;
  const ratios = similar.map((h) => h.finalCalories / h.aiCalories);
  const corrections = ratios.filter((r) => Math.abs(r - 1) >= CORRECTED).length;
  if (corrections < MIN_CORRECTIONS) return null;
  const m = median(ratios);
  if (Math.abs(m - 1) < MIN_EFFECT) return null;
  const factor = Math.round(Math.min(FACTOR_MAX, Math.max(FACTOR_MIN, m)) * 100) / 100;
  return { factor, basedOn: similar.length, corrections };
}

/** How many past meals are similar to this one (for the confidence boost). */
export function similarCount(name: string, history: PastMeal[]): number {
  return history.filter((h) => nameSimilarity(name, h.name) >= SIMILAR).length;
}

/**
 * Final 1–10 confidence: the AI's own score, raised when this person has
 * logged similar meals before (+1 for 1–2, +2 for 3 or more) and +1 when a
 * learned adjustment was applied. Always 1–10, whole numbers.
 *
 * History never lifts a low AI score: an unclear photo of a familiar meal is
 * still unclear, so the user should still be offered another angle.
 */
export function finalConfidence(aiScore: number, similar: number, adjusted: boolean): number {
  const base = Math.min(10, Math.max(1, Number.isFinite(aiScore) ? Math.round(aiScore) : 5));
  if (base < LOW_CONFIDENCE) return base;
  const boost = (similar >= 3 ? 2 : similar >= 1 ? 1 : 0) + (adjusted ? 1 : 0);
  return Math.min(10, base + boost);
}

/** Below this score the meal screen shows a likely range and the "make it more accurate" card. */
export const LOW_CONFIDENCE = 5;

/** Old entries only have high / medium / low. */
export function scoreFromLabel(label: string | null | undefined): number | null {
  return label === "high" ? 8 : label === "medium" ? 6 : label === "low" ? 3 : null;
}

/** Likely calorie range shown (as context only) when confidence is low: ±(10 − score) × 4 %. */
export function calorieRange(calories: number, score: number): { low: number; high: number } {
  const spread = Math.min(0.4, Math.max(0.05, (10 - score) * 0.04));
  const r = (v: number) => Math.round(v / 10) * 10;
  return { low: r(calories * (1 - spread)), high: r(calories * (1 + spread)) };
}
