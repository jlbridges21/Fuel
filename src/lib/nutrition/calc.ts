/**
 * Centralized, deterministic nutrition math. Every total shown in the app
 * flows through these functions (client) or the equivalent SQL view (server).
 * Values keep full precision internally; round only for display.
 */
import {
  NUTRIENT_KEYS,
  SECONDARY_KEYS,
  emptyNutrients,
  type EntrySource,
  type Ingredient,
  type NutrientKey,
  type Nutrients,
  type NutritionSource,
} from "./types";
import { convertQuantity, massToGrams } from "./units";

export interface Totals extends Nutrients {
  /** Nutrients for which at least one ingredient value was unknown. */
  incomplete: NutrientKey[];
}

/** Sum nutrients, ignoring unknown values but tracking incompleteness. */
export function sumNutrients(items: Array<Partial<Nutrients>>, multiplier = 1): Totals {
  const out = emptyNutrients(null) as Totals;
  const incomplete = new Set<NutrientKey>();
  for (const key of NUTRIENT_KEYS) {
    let sum: number | null = null;
    for (const item of items) {
      const v = item[key];
      if (v === null || v === undefined || Number.isNaN(v)) {
        incomplete.add(key);
        continue;
      }
      sum = (sum ?? 0) + v;
    }
    out[key] = sum === null ? null : sum * multiplier;
  }
  out.incomplete = items.length === 0 ? [] : [...incomplete];
  return out;
}

export function entryTotals(entry: { ingredients: Ingredient[]; serving_multiplier: number }): Totals {
  return sumNutrients(entry.ingredients, entry.serving_multiplier);
}

/** Scale every nutrient by a factor (null stays null). */
export function scaleNutrients<T extends Partial<Nutrients>>(n: T, factor: number): T {
  const out = { ...n };
  for (const key of NUTRIENT_KEYS) {
    const v = n[key];
    if (v !== null && v !== undefined) (out as Partial<Nutrients>)[key] = v * factor;
  }
  return out;
}

/** Nutrient consumed = nutrient per 100 g × grams ÷ 100 */
export function fromPer100g(per100: Partial<Nutrients>, grams: number): Nutrients {
  const out = emptyNutrients(null);
  for (const key of NUTRIENT_KEYS) {
    const v = per100[key];
    out[key] = v === null || v === undefined ? null : (v * grams) / 100;
  }
  return out;
}

/**
 * Change an ingredient's quantity and/or unit, scaling nutrients proportionally.
 * - If reference per-100 g data and a gram weight are available, recompute exactly.
 * - Mass↔mass and volume↔volume conversions are supported.
 * - Switching between incompatible units (e.g. cup → g) without known grams
 *   keeps nutrients unchanged and reports `converted: false`.
 */
export function rescaleIngredient(
  ing: Ingredient,
  newQuantity: number,
  newUnit: string = ing.unit,
): { ingredient: Ingredient; converted: boolean } {
  if (!(newQuantity > 0)) throw new Error("Quantity must be greater than zero");

  // Express the new amount in the *old* unit so we can compute a ratio.
  const inOldUnit = convertQuantity(newQuantity, newUnit, ing.unit);
  let ratio: number | null = inOldUnit !== null ? inOldUnit / ing.quantity : null;

  let newGrams: number | null = null;
  const directGrams = massToGrams(newQuantity, newUnit);
  if (directGrams !== null) {
    newGrams = directGrams;
    if (ratio === null && ing.grams && ing.grams > 0) ratio = directGrams / ing.grams;
  } else if (ratio !== null && ing.grams !== null) {
    newGrams = ing.grams * ratio;
  }

  if (ratio === null) {
    return { ingredient: { ...ing, quantity: newQuantity, unit: newUnit }, converted: false };
  }

  let nutrients: Nutrients;
  if (ing.ref_per_100g && newGrams !== null) {
    nutrients = fromPer100g(ing.ref_per_100g, newGrams);
  } else {
    nutrients = scaleNutrients(pickNutrients(ing), ratio);
  }

  return {
    ingredient: { ...ing, ...nutrients, quantity: newQuantity, unit: newUnit, grams: newGrams },
    converted: true,
  };
}

export function pickNutrients(n: Partial<Nutrients>): Nutrients {
  const out = emptyNutrients(null);
  for (const key of NUTRIENT_KEYS) {
    const v = n[key];
    out[key] = v === undefined ? null : v;
  }
  return out;
}

/** 4/4/9 estimate — informational only; never overrides an explicit calorie value. */
export function caloriesFromMacros(p: number | null, c: number | null, f: number | null): number | null {
  if (p === null || c === null || f === null) return null;
  return p * 4 + c * 4 + f * 9;
}

/** Determine the overall entry source from its ingredients. */
export function deriveEntrySource(ingredients: Array<{ source: NutritionSource }>): EntrySource {
  const set = new Set(ingredients.map((i) => i.source));
  if (set.size === 0) return "user";
  if (set.size === 1) return [...set][0];
  return "mixed";
}

export const PORTION_PRESETS = [
  { label: "¼", value: 0.25 },
  { label: "½", value: 0.5 },
  { label: "¾", value: 0.75 },
  { label: "1", value: 1 },
  { label: "1½", value: 1.5 },
  { label: "2", value: 2 },
];

// ---- Rounding for display -----------------------------------------------------

export function roundFor(key: NutrientKey, v: number): number {
  if (key === "calories" || key === "sodium_mg" || key === "cholesterol_mg") return Math.round(v);
  return v >= 10 ? Math.round(v) : Math.round(v * 10) / 10;
}

export function fmt(key: NutrientKey, v: number | null | undefined, withUnit = false): string {
  if (v === null || v === undefined) return "—";
  const r = roundFor(key, v);
  const s = key === "calories" ? r.toLocaleString("en-US") : String(r);
  if (!withUnit) return s;
  if (key === "calories") return `${s} cal`;
  return key.endsWith("_mg") ? `${s} mg` : `${s}g`;
}

export function hasUnknownSecondary(t: Totals): boolean {
  return SECONDARY_KEYS.some((k) => t.incomplete.includes(k));
}

/** Daily totals across entries (each already multiplied). */
export function dailyTotals(entries: Array<{ ingredients: Ingredient[]; serving_multiplier: number }>): Totals {
  const per = entries.map(entryTotals);
  const sum = sumNutrients(per);
  const incomplete = new Set<NutrientKey>(sum.incomplete);
  for (const t of per) t.incomplete.forEach((k) => incomplete.add(k));
  // A day with no entries is not "incomplete" — it simply has no data.
  sum.incomplete = entries.length ? [...incomplete] : [];
  return sum;
}
