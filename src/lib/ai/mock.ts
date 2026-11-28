import "server-only";
import type { ChatTurn, ProviderResult } from "./providers";
import type { AiFeature } from "./settings";

/**
 * Deterministic test double used ONLY when FUEL_MOCK_AI=1 in a non-production
 * environment (automated tests / local UI development without API keys).
 * `serverEnv.mockAi` refuses to enable this in production builds.
 */
export function mockGenerate(feature: AiFeature, turns: ChatTurn[]): ProviderResult {
  const usage = { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 };
  const last = turns[turns.length - 1]?.content ?? "";
  const ing = (name: string, quantity: number, unit: string, grams: number, cal: number, p: number, c: number, f: number, extra: Partial<Record<string, number | null>> = {}) => ({
    name,
    quantity,
    unit,
    estimated_grams: grams,
    preparation: null,
    visible: true,
    confidence: "medium",
    usda_search_term: null,
    calories: cal,
    protein_g: p,
    carbs_g: c,
    fat_g: f,
    fiber_g: extra.fiber_g ?? 0,
    sugar_g: extra.sugar_g ?? 0,
    sat_fat_g: extra.sat_fat_g ?? null,
    sodium_mg: extra.sodium_mg ?? null,
    cholesterol_mg: extra.cholesterol_mg ?? null,
  });

  if (feature === "label") {
    return {
      usage,
      text: JSON.stringify({
        is_nutrition_label: true,
        product_name: "Test Granola",
        brand: null,
        serving_size_text: "2/3 cup (55g)",
        serving_quantity: 0.667,
        serving_unit: "cup",
        serving_grams: 55,
        serving_ml: null,
        servings_per_container: 8,
        basis: "per_serving",
        calories: 230,
        protein_g: 6,
        carbs_g: 37,
        fat_g: 8,
        fiber_g: 4,
        sugar_g: 12,
        sat_fat_g: 1,
        sodium_mg: 160,
        cholesterol_mg: 0,
        unreadable_fields: [],
        notes: [],
      }),
    };
  }

  if (feature === "correction") {
    const meal = JSON.parse(last.match(/MEAL:\n([\s\S]*?)\n\nCORRECTION:/)?.[1] ?? "{}");
    const correction = last.split("CORRECTION:\n")[1] ?? "";
    const ingredients = (meal.ingredients ?? []).map((i: Record<string, unknown>) => ({ visible: true, confidence: "medium", usda_search_term: null, ...i }));
    let summary = "No changes made.";
    let mult: number | null = null;
    if (/diet/i.test(correction)) {
      for (const i of ingredients) {
        if (/dr pepper|soda|cola/i.test(String(i.name))) {
          i.name = "Diet Dr Pepper";
          i.calories = 0;
          i.carbs_g = 0;
          i.sugar_g = 0;
          summary = "Changed the soda to Diet Dr Pepper.";
        }
      }
    } else if (/half/i.test(correction)) {
      mult = 0.5;
      summary = "Set the portion to half of the meal.";
    }
    return {
      usage,
      text: JSON.stringify({
        contains_food: true,
        confidence: "medium",
        portion_note: null,
        brand: null,
        assumptions: [],
        uncertainties: [],
        clarification_questions: [],
        water_ml: null,
        suggested_preferences: [],
        ...meal,
        ingredients,
        change_summary: summary,
        servings_multiplier_change: mult,
      }),
    };
  }

  if (feature === "coach") {
    return { usage, text: "Based on your logged data today, try a lean protein like grilled chicken (about 40g protein) with vegetables to stay within your remaining calories." };
  }
  if (feature === "weekly_summary") {
    return { usage, text: JSON.stringify({ summary: "You logged consistently this week.", suggestions: ["Keep protein steady at each meal."] }) };
  }

  const isEmpty = /no food|blank wall/i.test(last);
  return {
    usage,
    text: JSON.stringify({
      contains_food: !isEmpty,
      meal_name: isEmpty ? "" : "Grilled Chicken & Rice",
      description: isEmpty ? "" : "Grilled chicken breast with white rice, broccoli and a Dr Pepper",
      confidence: "medium",
      portion_note: "Typical dinner plate",
      brand: null,
      ingredients: isEmpty
        ? []
        : [
            ing("Grilled chicken breast", 170, "g", 170, 280, 53, 0, 6, { cholesterol_mg: 145, sodium_mg: 120 }),
            ing("White rice, cooked", 200, "g", 200, 260, 5, 57, 0.6, { fiber_g: 0.8 }),
            ing("Broccoli, steamed", 100, "g", 100, 35, 2.4, 7, 0.4, { fiber_g: 3.3, sugar_g: 1.4 }),
            ing("Dr Pepper", 12, "fl oz", 368, 150, 0, 40, 0, { sugar_g: 40, sodium_mg: 55 }),
          ],
      assumptions: isEmpty ? [] : ["Chicken cooked with a small amount of oil"],
      uncertainties: [],
      clarification_questions: [],
      water_ml: null,
      suggested_preferences: [],
    }),
  };
}
