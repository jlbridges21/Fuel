import { z } from "zod";

/**
 * Structured output schemas for AI responses. All are validated server-side
 * with Zod after the provider returns, regardless of provider guarantees.
 */

const nullableNum = z.number().nullable();

export const aiIngredientSchema = z.object({
  name: z.string().min(1).max(200),
  quantity: z.number().positive(),
  unit: z.string().min(1).max(40),
  estimated_grams: nullableNum,
  preparation: z.string().nullable(),
  visible: z.boolean().describe("true if clearly visible/stated; false if assumed (oils, sauces, hidden ingredients)"),
  confidence: z.enum(["high", "medium", "low"]),
  usda_search_term: z
    .string()
    .nullable()
    .describe("Short generic USDA search phrase incl. cooked/raw state, e.g. 'chicken breast roasted'. null for branded/complex items."),
  calories: nullableNum,
  protein_g: nullableNum,
  carbs_g: nullableNum,
  fat_g: nullableNum,
  fiber_g: nullableNum,
  sugar_g: nullableNum,
  sat_fat_g: nullableNum,
  sodium_mg: nullableNum,
  cholesterol_mg: nullableNum,
});
export type AiIngredient = z.infer<typeof aiIngredientSchema>;

export const mealAnalysisSchema = z.object({
  contains_food: z.boolean().describe("false if no food or beverage can be identified"),
  meal_name: z.string().max(120),
  description: z.string().max(400),
  confidence: z.enum(["high", "medium", "low"]),
  portion_note: z.string().max(300).nullable(),
  brand: z.string().max(120).nullable(),
  ingredients: z.array(aiIngredientSchema).max(30),
  assumptions: z.array(z.string().max(200)).max(8),
  uncertainties: z.array(z.string().max(200)).max(8),
  clarification_questions: z.array(z.string().max(200)).max(3),
  water_ml: nullableNum.describe("Plain water volume only if explicitly identifiable, else null"),
  suggested_preferences: z
    .array(z.string().max(160))
    .max(2)
    .describe("Recurring personal habits worth remembering, only if the user explicitly stated them. Usually empty."),
});
export type MealAnalysis = z.infer<typeof mealAnalysisSchema>;

export const correctionSchema = mealAnalysisSchema.extend({
  change_summary: z.string().max(300).describe("One short sentence describing what changed"),
  servings_multiplier_change: nullableNum.describe(
    "If the user says they ate a fraction/multiple of the whole meal (e.g. 'I only ate half'), the factor (0.5). Otherwise null.",
  ),
  target_total_calories: nullableNum.describe(
    "If the user states what the WHOLE meal's calories should be (e.g. 'this was 700 calories', 'menu says 700'), that number. Otherwise null.",
  ),
  attached_product_index: nullableNum.describe(
    "Only when a PRODUCT block is provided: the 0-based index in your ingredients array of the ingredient that is that product. Otherwise null.",
  ),
});
export type MealCorrection = z.infer<typeof correctionSchema>;

export const labelSchema = z.object({
  is_nutrition_label: z.boolean(),
  product_name: z.string().max(160).nullable(),
  brand: z.string().max(120).nullable(),
  serving_size_text: z.string().max(80).nullable().describe("As printed, e.g. '2/3 cup (55g)'"),
  serving_quantity: nullableNum.describe("Numeric amount of the household serving, e.g. 0.667"),
  serving_unit: z.string().max(40).nullable().describe("Household unit, e.g. 'cup', 'piece', 'bottle'"),
  serving_grams: nullableNum,
  serving_ml: nullableNum,
  servings_per_container: nullableNum,
  basis: z.enum(["per_serving", "per_container", "per_100g", "per_100ml"]).describe("Which column the values below come from"),
  calories: nullableNum,
  protein_g: nullableNum,
  carbs_g: nullableNum,
  fat_g: nullableNum,
  fiber_g: nullableNum,
  sugar_g: nullableNum,
  sat_fat_g: nullableNum,
  sodium_mg: nullableNum,
  cholesterol_mg: nullableNum,
  unreadable_fields: z.array(z.string().max(40)).max(12),
  notes: z.array(z.string().max(200)).max(4),
});
export type LabelAnalysis = z.infer<typeof labelSchema>;

export const weeklyNarrativeSchema = z.object({
  summary: z.string().max(900),
  suggestions: z.array(z.string().max(200)).max(3),
});

/**
 * Convert a Zod schema to a JSON schema accepted by provider structured
 * output modes: every object gets additionalProperties:false and all
 * properties required (nullable types express optionality); unsupported
 * numeric/string constraints are stripped (Zod re-validates them).
 */
export function toProviderJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const raw = z.toJSONSchema(schema, { target: "draft-2020-12", unrepresentable: "any" }) as Record<string, unknown>;
  const strip = new Set([
    "$schema",
    "minimum",
    "maximum",
    "exclusiveMinimum",
    "exclusiveMaximum",
    "multipleOf",
    "minLength",
    "maxLength",
    "minItems",
    "maxItems",
    "pattern",
    "format",
  ]);
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === "object") {
      const obj = node as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj)) {
        if (strip.has(k)) continue;
        out[k] = walk(v);
      }
      if (out.type === "object" && out.properties) {
        out.additionalProperties = false;
        out.required = Object.keys(out.properties as object);
      }
      return out;
    }
    return node;
  };
  return walk(raw) as Record<string, unknown>;
}

// ------------------------------------------------------------------------------------------ Fuel Run

const nStr = z.string().max(40).nullable();
export const workoutScreenshotSchema = z.object({
  is_workout: z.boolean(),
  activity_type: z.enum(["running", "walking", "hiking", "cycling", "treadmill_running", "other"]).nullable(),
  date: z.string().max(40).nullable().describe("Date as shown, or ISO yyyy-mm-dd if unambiguous"),
  distance_value: z.number().nullable(),
  distance_unit: z.enum(["mi", "km", "m"]).nullable(),
  time: nStr.describe("Single unlabeled duration as shown"),
  moving_time: nStr,
  elapsed_time: nStr,
  avg_pace: nStr.describe("e.g. 9:32"),
  pace_unit: z.enum(["mi", "km"]).nullable(),
  avg_hr: z.number().nullable(),
  max_hr: z.number().nullable(),
  calories: z.number().nullable(),
  elevation_value: z.number().nullable(),
  elevation_unit: z.enum(["ft", "m"]).nullable(),
  splits: z.array(z.object({ distance_value: z.number().nullable(), distance_unit: z.enum(["mi", "km", "m"]).nullable(), time: nStr, avg_hr: z.number().nullable() })).max(60),
  source_app: z.string().max(40).nullable(),
  notes: z.array(z.string().max(160)).max(4),
});
export type WorkoutScreenshot = z.infer<typeof workoutScreenshotSchema>;

export const runCoachReplySchema = z.object({
  reply: z.string().max(4000),
  action: z
    .object({
      type: z.enum(["move_workout", "ease_workout", "skip_workout", "set_long_run_day", "pause_plan", "add_race"]),
      workout_id: z.string().max(40).nullable(),
      to_date: z.string().max(10).nullable(),
      weekday: z.number().nullable(),
      days: z.number().nullable(),
      name: z.string().max(100).nullable(),
      date: z.string().max(10).nullable(),
      distance_km: z.number().nullable(),
      priority: z.enum(["B", "C"]).nullable(),
      summary: z.string().max(200),
    })
    .nullable(),
});
export type RunCoachReply = z.infer<typeof runCoachReplySchema>;

export const runAdjustSchema = z.object({
  workflow: z.enum(["injury", "pain", "illness", "fatigue", "vacation", "break", "schedule", "missed", "race_date", "goal", "none"]),
  urgent: z.boolean(),
  start_date: z.string().max(10).nullable(),
  end_date: z.string().max(10).nullable(),
  summary: z.string().max(240),
});

export const runTextSchema = z.object({ text: z.string().max(2000) });
