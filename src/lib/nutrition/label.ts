import { NUTRIENT_KEYS, type Ingredient, type Nutrients } from "./types";

export type LabelBasis = "per_serving" | "per_container" | "per_100g" | "per_100ml";

export interface LabelValues extends Nutrients {
  name: string;
  basis: LabelBasis;
  serving_text: string | null;
  serving_grams: number | null;
  serving_ml: number | null;
  servings_per_container: number | null;
}

/**
 * Deterministic label math.
 *  - per_serving: amount = number of servings
 *  - per_container: amount = fraction of the container (1 = whole)
 *  - per_100g / per_100ml: amount = grams / ml eaten
 */
export function labelToIngredient(v: LabelValues, amount: number): Ingredient {
  if (!(amount > 0)) throw new Error("Amount must be greater than zero");
  let factor: number;
  let quantity: number;
  let unit: string;
  let grams: number | null = null;
  switch (v.basis) {
    case "per_serving":
      factor = amount;
      quantity = amount;
      unit = amount === 1 ? "serving" : "servings";
      grams = v.serving_grams ? v.serving_grams * amount : null;
      break;
    case "per_container":
      factor = amount;
      quantity = amount;
      unit = "container";
      grams = v.serving_grams && v.servings_per_container ? v.serving_grams * v.servings_per_container * amount : null;
      break;
    case "per_100g":
      factor = amount / 100;
      quantity = amount;
      unit = "g";
      grams = amount;
      break;
    case "per_100ml":
      factor = amount / 100;
      quantity = amount;
      unit = "ml";
      grams = null;
      break;
  }
  const n = {} as Nutrients;
  for (const k of NUTRIENT_KEYS) {
    const val = v[k];
    n[k] = val === null || val === undefined || Number.isNaN(val) ? null : val * factor;
  }
  const per100 =
    v.basis === "per_100g" ? Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, v[k]])) : v.basis === "per_serving" && v.serving_grams ? Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, v[k] === null ? null : (v[k]! * 100) / v.serving_grams!])) : null;
  return {
    name: v.name || "Packaged food",
    quantity,
    unit,
    grams,
    ...n,
    source: "label",
    confidence: "high",
    is_assumed: false,
    note: v.serving_text ? `Label serving: ${v.serving_text}` : null,
    ref_per_100g: per100 as Partial<Nutrients> | null,
  };
}
