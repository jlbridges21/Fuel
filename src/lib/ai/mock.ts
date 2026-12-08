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
    preparation: "",
    visible: true,
    confidence: "medium",
    usda_search_term: "",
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
        brand: "",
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
    const ingredients = (meal.ingredients ?? []).map((i: Record<string, unknown>) => ({ visible: true, confidence: "medium", ...i, preparation: i.preparation ?? "", usda_search_term: i.usda_search_term ?? "" }));
    let summary = "No changes made.";
    let mult: number | null = null;
    let target: number | null = null;
    let productIndex: number | null = null;
    const hasProduct = /\n\nPRODUCT \(verified/.test(last);
    if (hasProduct) {
      ingredients.push({ name: "Scanned product", quantity: 1, unit: "serving", estimated_grams: 50, preparation: "", visible: true, confidence: "high", usda_search_term: "", calories: 999, protein_g: null, carbs_g: null, fat_g: null, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null, cholesterol_mg: null });
      productIndex = ingredients.length - 1;
      summary = "Added the scanned product.";
    } else if (/(\d+)\s*cal/i.test(correction)) {
      target = Number(correction.match(/(\d+)\s*cal/i)![1]);
      summary = "Scaled the meal to the stated calories.";
    } else if (/diet/i.test(correction)) {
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
        confidence_score: 8,
        confidence_reason: "",
        portion_note: "",
        brand: "",
        assumptions: [],
        uncertainties: [],
        clarification_questions: [],
        water_ml: null,
        suggested_preferences: [],
        ...meal,
        ingredients,
        change_summary: summary,
        servings_multiplier_change: mult,
        target_total_calories: target,
        attached_product_index: productIndex,
      }),
    };
  }

  if (feature === "run_screenshot") {
    const empty = /blank|not a workout/i.test(last);
    return {
      usage,
      text: JSON.stringify({
        is_workout: !empty,
        activity_type: empty ? null : "running",
        date: "",
        distance_value: empty ? null : 5.02,
        distance_unit: empty ? null : "mi",
        time: "",
        moving_time: empty ? "" : "48:12",
        elapsed_time: empty ? "" : "49:03",
        avg_pace: empty ? "" : "9:36",
        pace_unit: empty ? null : "mi",
        avg_hr: empty ? null : 148,
        max_hr: empty ? null : 166,
        calories: empty ? null : 512,
        elevation_value: empty ? null : 120,
        elevation_unit: empty ? null : "ft",
        splits: empty ? [] : [["9:41"], ["9:38"], ["9:35"], ["9:33"], ["9:29"]].map(([t]) => ({ distance_value: 1, distance_unit: "mi", time: t, avg_hr: null })),
        source_app: empty ? "" : "Garmin Connect",
        notes: [],
      }),
    };
  }
  if (feature === "run_coach") {
    const wantsMove = /move.*long run/i.test(last);
    return { usage, text: JSON.stringify({ reply: wantsMove ? "Sure — moving your long run to Sunday keeps a recovery day after Friday's session. Confirm below to apply it." : "Today's run is easy on purpose: it builds aerobic fitness while you recover from your last quality session. Keep it conversational.", action: wantsMove ? { type: "set_long_run_day", workout_id: null, to_date: null, weekday: 7, days: null, name: null, date: null, distance_km: null, priority: null, summary: "Make Sunday your long-run day" } : null }) };
  }
  if (feature === "run_adjust") return { usage, text: JSON.stringify({ workflow: /vacation|trip|holiday/i.test(last) ? "vacation" : /sick|cold|flu/i.test(last) ? "illness" : "none", urgent: false, start_date: null, end_date: null, summary: "Mapped from your description." }) };
  if (feature === "run_plan" || feature === "run_weekly" || feature === "run_race") {
    const text = feature === "run_plan" ? "This plan builds your aerobic base first, then adds focused quality sessions and a progressing long run before a taper into race day." : feature === "run_weekly" ? "You completed the runs logged this week. Next week keeps the same structure with a slightly longer long run." : "- Start controlled for the first mile.\n- Take fuel as practised.\n- Drink to thirst.";
    return { usage, text: JSON.stringify({ text }) };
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
      confidence: /mush|unclear/i.test(last) ? "low" : "medium",
      confidence_score: /mush|unclear/i.test(last) ? 3 : 7,
      confidence_reason: /mush|unclear/i.test(last) ? "Can't tell if it's rice or pasta" : "",
      portion_note: "Typical dinner plate",
      brand: "",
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
