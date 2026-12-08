import { describe, expect, it } from "vitest";
import { parseAmount, parseRecipeHtml, parseServings } from "@/lib/nutrition/recipe";
import { mealSlotForHour, suggestRepeats, type HistoryEntry } from "@/lib/nutrition/suggestions";

const TODAY = "2026-12-10"; // Thursday
const e = (id: string, date: string, meal: HistoryEntry["meal_type"], name: string, cal = 400): HistoryEntry => ({ id, local_date: date, meal_type: meal, name, calories: cal });

describe("one-tap repeat suggestions", () => {
  const history = [
    e("b1", "2026-12-09", "breakfast", "Oatmeal with berries", 350),
    e("b2", "2026-12-08", "breakfast", "Oatmeal with berries", 350),
    e("b3", "2026-12-05", "breakfast", "Oatmeal with berries", 350),
    e("b4", "2026-12-09", "breakfast", "Latte", 190),
    e("l1", "2026-12-08", "lunch", "Turkey sandwich", 520),
    e("l2", "2026-12-08", "lunch", "Chips", 150),
    e("d1", "2026-12-09", "dinner", "Salmon and rice", 700),
  ];

  it("picks the meal that fits the time of day", () => {
    expect(mealSlotForHour(7)).toBe("breakfast");
    expect(mealSlotForHour(12)).toBe("lunch");
    expect(mealSlotForHour(15)).toBe("snack");
    expect(mealSlotForHour(19)).toBe("dinner");
    expect(mealSlotForHour(23)).toBe("snack");
  });

  it("morning: your usual breakfast and yesterday's whole breakfast, never dinner", () => {
    const s = suggestRepeats({ today: TODAY, hour: 7, history, todayEntries: [] });
    expect(s.map((x) => x.label)).toEqual(["Your usual breakfast", "Same as yesterday's breakfast"]);
    expect(s[0].entryIds).toEqual(["b1"]);
    expect(s[1].entryIds.sort()).toEqual(["b1", "b4"]);
    expect(s[1].calories).toBe(540);
    expect(s.every((x) => x.mealType === "breakfast")).toBe(true);
  });

  it("lunch: names the weekday and repeats every item of that lunch", () => {
    const s = suggestRepeats({ today: TODAY, hour: 12, history, todayEntries: [] });
    expect(s).toHaveLength(1);
    expect(s[0].label).toBe("Same as Tuesday's lunch");
    expect(s[0].detail).toBe("Turkey sandwich + Chips");
  });

  it("nothing once that meal is logged today, or when there's no history", () => {
    expect(suggestRepeats({ today: TODAY, hour: 8, history, todayEntries: [{ name: "Eggs", meal_type: "breakfast" }] })).toEqual([]);
    expect(suggestRepeats({ today: TODAY, hour: 19, history: [], todayEntries: [] })).toEqual([]);
  });

  it("doesn't offer a 'usual' from fewer than 3 days, or a 'same as' older than a week", () => {
    const old = [e("x", "2026-11-20", "dinner", "Tacos"), e("y", "2026-11-21", "dinner", "Tacos")];
    expect(suggestRepeats({ today: TODAY, hour: 19, history: old, todayEntries: [] })).toEqual([]);
  });
});

describe("recipe import (no AI)", () => {
  const page = (ld: unknown) => `<html><head><script type="application/ld+json">${JSON.stringify(ld)}</script></head><body>x</body></html>`;

  it("reads title, servings, ingredients and per-serving nutrition from schema.org data", () => {
    const html = page({
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebSite", name: "Example Kitchen" },
        {
          "@type": ["Recipe"],
          name: "Chicken &amp; Rice Bowls",
          recipeYield: ["4", "4 servings"],
          recipeIngredient: ["1 lb chicken breast", "2 cups <b>rice</b>"],
          image: [{ "@type": "ImageObject", url: "https://example.com/bowl.jpg" }],
          nutrition: { "@type": "NutritionInformation", calories: "520 kcal", proteinContent: "38 g", carbohydrateContent: "55g", fatContent: "14 g", sodiumContent: "0.6 g", fiberContent: "3 g" },
        },
      ],
    });
    const r = parseRecipeHtml(html, "https://www.example.com/bowls")!;
    expect(r.title).toBe("Chicken & Rice Bowls");
    expect(r.servings).toBe(4);
    expect(r.siteName).toBe("Example Kitchen");
    expect(r.ingredients).toEqual(["1 lb chicken breast", "2 cups rice"]);
    expect(r.perServing).toMatchObject({ calories: 520, protein_g: 38, carbs_g: 55, fat_g: 14, sodium_mg: 600, fiber_g: 3 });
    expect(r.image).toBe("https://example.com/bowl.jpg");
  });

  it("handles recipes without nutrition and pages without recipes", () => {
    const r = parseRecipeHtml(page({ "@type": "Recipe", name: "Grandma's Pie", recipeYield: "Serves 8" }), "https://pies.example.org/x")!;
    expect(r.perServing).toBeNull();
    expect(r.servings).toBe(8);
    expect(r.siteName).toBe("pies.example.org");
    expect(parseRecipeHtml("<html><body>No recipe here</body></html>")).toBeNull();
    expect(parseRecipeHtml('<script type="application/ld+json">{not json</script>')).toBeNull();
  });

  it("parses amounts and yields in common formats", () => {
    expect(parseAmount("1,200 mg", "mg")).toBe(1200);
    expect(parseAmount("1.2 g", "mg")).toBe(1200);
    expect(parseAmount(250, "kcal")).toBe(250);
    expect(parseAmount("n/a", "g")).toBeNull();
    expect(parseServings("8-10 slices")).toBe(8);
    expect(parseServings(6)).toBe(6);
    expect(parseServings("a few")).toBeNull();
  });
});
