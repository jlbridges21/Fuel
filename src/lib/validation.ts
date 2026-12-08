import { z } from "zod";
import { ACTIVITIES } from "./activity/exercise";

/** Shared request validation schemas (used by API routes and client forms). */

const nutrient = z.number().finite().min(0).max(100000).nullable();

export const ingredientInput = z.object({
  name: z.string().trim().min(1).max(200),
  quantity: z.number().finite().positive().max(100000),
  unit: z.string().trim().min(1).max(40),
  grams: z.number().finite().min(0).max(100000).nullable(),
  calories: nutrient,
  protein_g: nutrient,
  carbs_g: nutrient,
  fat_g: nutrient,
  fiber_g: nutrient,
  sugar_g: nutrient,
  sat_fat_g: nutrient,
  sodium_mg: nutrient,
  cholesterol_mg: nutrient,
  source: z.enum(["ai", "label", "usda", "product_db", "user"]),
  external_id: z.string().max(80).nullable().optional(),
  confidence: z.enum(["high", "medium", "low"]).nullable().optional(),
  is_assumed: z.boolean().optional(),
  preparation: z.string().max(120).nullable().optional(),
  note: z.string().max(300).nullable().optional(),
  ref_per_100g: z.record(z.string(), z.number().nullable()).nullable().optional(),
});
export type IngredientInput = z.infer<typeof ingredientInput>;

export const mealType = z.enum(["breakfast", "lunch", "dinner", "snack"]);
export const isoDateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const timeStr = z.string().regex(/^\d{1,2}:\d{2}$/);

export const createEntryInput = z.object({
  client_request_id: z.string().uuid(),
  name: z.string().trim().min(1).max(200),
  description: z.string().max(2000).nullable().optional(),
  local_date: isoDateStr,
  time: timeStr.optional(),
  meal_type: mealType.optional(),
  method: z.enum(["search", "manual", "favorite", "repeat", "barcode", "label"]),
  serving_multiplier: z.number().positive().max(50).default(1),
  notes: z.string().max(2000).nullable().optional(),
  ingredients: z.array(ingredientInput).min(1).max(40),
  photo_path: z.string().max(200).nullable().optional(),
  favorite_id: z.string().uuid().optional(),
  ai_meta: z.record(z.string(), z.unknown()).optional(),
});

export const updateEntryInput = z.object({
  version: z.number().int().positive(),
  name: z.string().trim().min(1).max(200).optional(),
  meal_type: mealType.optional(),
  local_date: isoDateStr.optional(),
  time: timeStr.optional(),
  serving_multiplier: z.number().positive().max(50).optional(),
  notes: z.string().max(2000).nullable().optional(),
  ingredients: z.array(ingredientInput).min(1).max(40).optional(),
  undo: z.boolean().optional(),
  /** The user says the AI estimate looks right (hides the low-confidence card). */
  confirm_estimate: z.boolean().optional(),
});

export const aiLogContext = z.object({
  client_request_id: z.string().uuid(),
  local_date: isoDateStr,
  time: timeStr.optional(),
  meal_type: mealType.optional(),
});

export const templateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  activity: z.enum(ACTIVITIES),
  duration_min: z.number().positive().max(1440).nullable().optional(),
  distance_km: z.number().positive().max(1000).nullable().optional(),
  intensity: z.enum(["light", "moderate", "vigorous"]).nullable().optional(),
  calories: z.number().min(0).max(10000).nullable().optional(),
});
