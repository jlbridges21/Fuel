export const NUTRIENT_KEYS = [
  "calories",
  "protein_g",
  "carbs_g",
  "fat_g",
  "fiber_g",
  "sugar_g",
  "sat_fat_g",
  "sodium_mg",
  "cholesterol_mg",
] as const;

export type NutrientKey = (typeof NUTRIENT_KEYS)[number];

/** Nutrient values. `null` = unknown (never treated as zero). */
export type Nutrients = Record<NutrientKey, number | null>;

export const SECONDARY_KEYS: NutrientKey[] = ["fiber_g", "sugar_g", "sat_fat_g", "sodium_mg", "cholesterol_mg"];

export const NUTRIENT_META: Record<NutrientKey, { label: string; short: string; unit: string }> = {
  calories: { label: "Calories", short: "Cal", unit: "kcal" },
  protein_g: { label: "Protein", short: "P", unit: "g" },
  carbs_g: { label: "Carbs", short: "C", unit: "g" },
  fat_g: { label: "Fat", short: "F", unit: "g" },
  fiber_g: { label: "Fiber", short: "Fiber", unit: "g" },
  sugar_g: { label: "Sugar", short: "Sugar", unit: "g" },
  sat_fat_g: { label: "Saturated fat", short: "Sat fat", unit: "g" },
  sodium_mg: { label: "Sodium", short: "Sodium", unit: "mg" },
  cholesterol_mg: { label: "Cholesterol", short: "Chol", unit: "mg" },
};

export type NutritionSource = "ai" | "label" | "usda" | "product_db" | "user";
export type EntrySource = NutritionSource | "mixed";
export type Confidence = "high" | "medium" | "low";
export type MealType = "breakfast" | "lunch" | "dinner" | "snack";
export type LogMethod =
  | "photo"
  | "label"
  | "text"
  | "voice"
  | "search"
  | "manual"
  | "favorite"
  | "repeat"
  | "barcode";

export const MEAL_TYPES: MealType[] = ["breakfast", "lunch", "dinner", "snack"];

export const SOURCE_LABEL: Record<EntrySource, string> = {
  ai: "AI estimate",
  label: "Nutrition label",
  usda: "USDA reference",
  product_db: "Product database",
  user: "Entered by you",
  mixed: "Mixed sources",
};

export interface Ingredient extends Nutrients {
  id?: string;
  name: string;
  quantity: number;
  unit: string;
  grams: number | null;
  source: NutritionSource;
  external_id?: string | null;
  confidence?: Confidence | null;
  is_assumed?: boolean;
  preparation?: string | null;
  note?: string | null;
  /** Reference nutrients per 100 g from a database, for exact re-scaling. */
  ref_per_100g?: Partial<Nutrients> | null;
}

export interface AiMeta {
  /** 1–10, after the personal-history boost. */
  confidence_score?: number | null;
  confidence_reason?: string | null;
  /** Raw AI calories for the whole meal (before personal adjustment and portion). */
  ai_calories?: number | null;
  /** Applied learned adjustment from the user's past corrections. */
  personal_adjustment?: { factor: number; basedOn: number; corrections: number } | null;
  /** The user said the estimate looks right. */
  confirmed?: boolean;
  assumptions?: string[];
  uncertainties?: string[];
  questions?: string[];
  brand?: string | null;
  portion_note?: string | null;
  change_summary?: string | null;
  suggested_preferences?: string[];
  label?: {
    serving_size?: string | null;
    serving_grams?: number | null;
    servings_per_container?: number | null;
    servings_consumed?: number;
    missing?: string[];
  };
}

export interface FoodEntry {
  id: string;
  user_id: string;
  client_request_id: string;
  name: string;
  description: string | null;
  logged_at: string;
  local_date: string;
  timezone: string;
  meal_type: MealType;
  method: LogMethod;
  serving_multiplier: number;
  source: EntrySource;
  confidence: Confidence | null;
  ai_meta: AiMeta;
  notes: string | null;
  version: number;
  previous_snapshot: unknown;
  created_at: string;
  updated_at: string;
  ingredients: Ingredient[];
  photo_url?: string | null;
  photo_id?: string | null;
}

export function emptyNutrients(value: number | null = null): Nutrients {
  return {
    calories: value,
    protein_g: value,
    carbs_g: value,
    fat_g: value,
    fiber_g: value,
    sugar_g: value,
    sat_fat_g: value,
    sodium_mg: value,
    cholesterol_mg: value,
  };
}
