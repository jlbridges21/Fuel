import { describe, expect, it } from "vitest";
import { caloriesFromMacros, dailyTotals, deriveEntrySource, entryTotals, fmt, fromPer100g, rescaleIngredient, scaleNutrients, sumNutrients } from "@/lib/nutrition/calc";
import { parseCalorieTarget, parsePortionCorrection, scaleIngredients } from "@/lib/nutrition/corrections";
import { estimateExerciseCalories } from "@/lib/nutrition/exercise";
import { labelToIngredient, type LabelValues } from "@/lib/nutrition/label";
import { emptyNutrients, type Ingredient } from "@/lib/nutrition/types";
import { cmToFeetInches, convertQuantity, feetInchesToCm, flOzToMl, kgToLb, lbToKg, massToGrams, mlToFlOz } from "@/lib/nutrition/units";

const ing = (over: Partial<Ingredient> = {}): Ingredient => ({
  ...emptyNutrients(null),
  name: "Chicken breast",
  quantity: 170,
  unit: "g",
  grams: 170,
  calories: 280.5,
  protein_g: 52.7,
  carbs_g: 0,
  fat_g: 6.1,
  source: "ai",
  ...over,
});

describe("units", () => {
  it("converts body weight both ways without drift", () => {
    expect(lbToKg(kgToLb(81.3))).toBeCloseTo(81.3, 10);
    expect(kgToLb(100)).toBeCloseTo(220.462, 2);
  });
  it("converts height", () => {
    expect(feetInchesToCm(5, 10)).toBeCloseTo(177.8, 5);
    expect(cmToFeetInches(177.8)).toEqual({ feet: 5, inches: 10 });
    expect(cmToFeetInches(182.8)).toEqual({ feet: 6, inches: 0 });
  });
  it("converts water", () => {
    expect(flOzToMl(8)).toBeCloseTo(236.588, 2);
    expect(mlToFlOz(flOzToMl(16))).toBeCloseTo(16, 10);
  });
  it("converts mass and volume within the same dimension only", () => {
    expect(massToGrams(2, "oz")).toBeCloseTo(56.699, 2);
    expect(convertQuantity(1, "cup", "tbsp")).toBeCloseTo(16, 6);
    expect(convertQuantity(1, "lb", "g")).toBeCloseTo(453.592, 2);
    // Volume → mass requires density: refuse.
    expect(convertQuantity(1, "cup", "g")).toBeNull();
    expect(convertQuantity(1, "piece", "g")).toBeNull();
  });
});

describe("totals & missing values", () => {
  it("sums known values and keeps unknown as unknown (not zero)", () => {
    const t = sumNutrients([ing(), ing({ name: "Rice", calories: 260, protein_g: 5, carbs_g: 57, fat_g: 0.6, fiber_g: null })]);
    expect(t.calories).toBeCloseTo(540.5);
    expect(t.protein_g).toBeCloseTo(57.7);
    expect(t.fiber_g).toBeNull();
    expect(t.incomplete).toContain("fiber_g");
    expect(t.incomplete).not.toContain("calories");
  });
  it("distinguishes zero from unknown", () => {
    const t = sumNutrients([ing({ sugar_g: 0 }), ing({ sugar_g: null })]);
    expect(t.sugar_g).toBe(0);
    expect(t.incomplete).toContain("sugar_g");
  });
  it("applies serving multiplier to entry totals", () => {
    const e = { ingredients: [ing(), ing({ calories: 100 })], serving_multiplier: 0.5 };
    expect(entryTotals(e).calories).toBeCloseTo(190.25);
  });
  it("daily totals exclude nothing they shouldn't and empty days are not incomplete", () => {
    expect(dailyTotals([]).calories).toBeNull();
    expect(dailyTotals([]).incomplete).toEqual([]);
    const d = dailyTotals([
      { ingredients: [ing()], serving_multiplier: 1 },
      { ingredients: [ing({ calories: 200 })], serving_multiplier: 2 },
    ]);
    expect(d.calories).toBeCloseTo(680.5);
  });
  it("repeated portion changes don't accumulate rounding error (base preserved)", () => {
    const base = { ingredients: [ing({ calories: 333.333 })], serving_multiplier: 1 };
    let m = 1;
    for (const next of [0.25, 0.5, 0.75, 1.5, 2, 1]) m = next;
    expect(entryTotals({ ...base, serving_multiplier: m }).calories).toBeCloseTo(333.333, 6);
  });
});

describe("scaling", () => {
  it("per-100g formula", () => {
    const n = fromPer100g({ calories: 165, protein_g: 31, fat_g: 3.6, carbs_g: 0 }, 150);
    expect(n.calories).toBeCloseTo(247.5);
    expect(n.protein_g).toBeCloseTo(46.5);
    expect(n.fiber_g).toBeNull();
  });
  it("scaleNutrients keeps nulls", () => {
    expect(scaleNutrients({ calories: 100, fiber_g: null }, 2)).toEqual({ calories: 200, fiber_g: null });
  });
  it("rescales an ingredient proportionally for a new quantity", () => {
    const { ingredient, converted } = rescaleIngredient(ing(), 85);
    expect(converted).toBe(true);
    expect(ingredient.calories).toBeCloseTo(140.25);
    expect(ingredient.grams).toBeCloseTo(85);
  });
  it("rescales across mass units", () => {
    const { ingredient } = rescaleIngredient(ing(), 6, "oz");
    expect(ingredient.grams).toBeCloseTo(170.097, 2);
    expect(ingredient.calories).toBeCloseTo(280.5 * (170.097 / 170), 1);
  });
  it("uses reference per-100g data when available", () => {
    const { ingredient } = rescaleIngredient(ing({ ref_per_100g: { calories: 165, protein_g: 31 } }), 200);
    expect(ingredient.calories).toBeCloseTo(330);
    expect(ingredient.protein_g).toBeCloseTo(62);
  });
  it("does not convert volume to mass without density", () => {
    const { ingredient, converted } = rescaleIngredient(ing({ unit: "cup", quantity: 1, grams: null }), 1, "g");
    expect(converted).toBe(false);
    expect(ingredient.calories).toBe(280.5);
  });
  it("rejects non-positive quantities", () => {
    expect(() => rescaleIngredient(ing(), 0)).toThrow();
  });
});

describe("misc calc", () => {
  it("4/4/9 estimate is informational", () => {
    expect(caloriesFromMacros(30, 40, 10)).toBe(370);
    expect(caloriesFromMacros(30, null, 10)).toBeNull();
  });
  it("derives entry source", () => {
    expect(deriveEntrySource([{ source: "usda" }, { source: "usda" }])).toBe("usda");
    expect(deriveEntrySource([{ source: "usda" }, { source: "ai" }])).toBe("mixed");
  });
  it("formats for display only", () => {
    expect(fmt("calories", 1234.6)).toBe("1,235");
    expect(fmt("protein_g", 4.44)).toBe("4.4");
    expect(fmt("protein_g", 44.4)).toBe("44");
    expect(fmt("fiber_g", null)).toBe("—");
  });
});

describe("label math", () => {
  const label: LabelValues = {
    ...emptyNutrients(null),
    name: "Granola",
    basis: "per_serving",
    serving_text: "2/3 cup (55g)",
    serving_grams: 55,
    serving_ml: null,
    servings_per_container: 8,
    calories: 230,
    protein_g: 6,
    carbs_g: 37,
    fat_g: 8,
    sodium_mg: 160,
  };
  it("multiplies per-serving values by servings eaten", () => {
    const i = labelToIngredient(label, 1.5);
    expect(i.calories).toBe(345);
    expect(i.grams).toBe(82.5);
    expect(i.source).toBe("label");
    expect(i.fiber_g).toBeNull();
    expect(i.ref_per_100g?.calories).toBeCloseTo(418.18, 1);
  });
  it("handles per-100g labels by grams eaten", () => {
    const i = labelToIngredient({ ...label, basis: "per_100g", calories: 400 }, 30);
    expect(i.calories).toBeCloseTo(120);
    expect(i.unit).toBe("g");
  });
  it("handles per-container fractions", () => {
    expect(labelToIngredient({ ...label, basis: "per_container", calories: 1840 }, 0.25).calories).toBe(460);
  });
});

describe("deterministic portion corrections", () => {
  it.each([
    ["I only ate half", 0.5],
    ["I ate half of it", 0.5],
    ["I only ate 60%", 0.6],
    ["ate three quarters", 0.75],
    ["I had another serving of the same meal", 2],
  ])("%s → %d", (text, factor) => {
    expect(parsePortionCorrection(text)?.factor).toBeCloseTo(factor as number);
  });
  it.each(["I only ate half the rice", "That's chicken thigh, not chicken breast", "There were actually three eggs", "The entire meal was 400 grams", "Add one slice of cheese", "That's Diet Dr Pepper, not regular Dr Pepper"])("needs AI: %s", (text) => {
    expect(parsePortionCorrection(text)).toBeNull();
  });
});

describe("exercise estimate", () => {
  it("uses MET × kg × hours", () => {
    expect(estimateExerciseCalories("running", 30, 80)).toBe(392);
    expect(estimateExerciseCalories("walking", 30, null)).toBeNull();
  });
});

describe("calorie target corrections", () => {
  it.each([
    ["this meal was 700 calories total", 700],
    ["This meal was 700 calories", 700],
    ["700 calories", 700],
    ["700 cal", 700],
    ["The menu says it's 700 calories", 700],
    ["it should be 1,200 kcal", 1200],
    ["The whole salad was 700 calories", 700],
  ])("target: %s", (text, n) => {
    expect(parseCalorieTarget(text)).toBe(n);
  });
  it.each(["add 200 calories of dressing", "the dressing is 150 calories", "remove 100 calories", "I only ate half", "It was 700 calories, not 900 calories", "each taco is 200 calories"])("not a target: %s", (text) => {
    expect(parseCalorieTarget(text)).toBeNull();
  });
  it("scales weights and nutrients but keeps quantities", () => {
    const [a] = scaleIngredients([{ name: "Salad", quantity: 1, unit: "bowl", grams: 400, calories: 893, protein_g: 40, carbs_g: 30, fat_g: 60, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null, cholesterol_mg: null }], 700 / 893);
    expect(a.calories).toBeCloseTo(700, 1);
    expect(a.quantity).toBe(1);
    expect(a.grams).toBeCloseTo(313.55, 1);
    expect(a.fiber_g).toBeNull();
  });
});
