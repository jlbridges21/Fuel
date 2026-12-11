import { describe, expect, it } from "vitest";
import { trimTruncatedReply, TRUNCATION_NOTE } from "@/lib/ai/text";
import { calorieRange, finalConfidence, nameSimilarity, personalAdjustment, scoreFromLabel, similarCount, type PastMeal } from "@/lib/nutrition/learning";
import { runEnabledFor } from "@/lib/run/access";

const bowl = (ai: number, final: number, name = "Chicken Burrito Bowl"): PastMeal => ({ name, aiCalories: ai, finalCalories: final });

describe("meal name similarity", () => {
  it("matches the same kind of meal and ignores generic words", () => {
    expect(nameSimilarity("Chicken Bowl", "Chicken Burrito Bowl")).toBeGreaterThanOrEqual(0.5);
    expect(nameSimilarity("Chicken bowls with rice", "chicken bowl & rice")).toBe(1);
    expect(nameSimilarity("Grilled chicken salad", "Chicken Bowl")).toBeLessThan(0.5);
    expect(nameSimilarity("Pasta", "Pancakes")).toBe(0);
  });
});

describe("personal adjustment from corrections", () => {
  it("needs at least two corrections", () => {
    expect(personalAdjustment("Chicken bowl", [bowl(600, 720)])).toBeNull();
    expect(personalAdjustment("Chicken bowl", [])).toBeNull();
  });
  it("adjusts up after repeated upward corrections", () => {
    const adj = personalAdjustment("Chicken bowl", [bowl(600, 720), bowl(650, 780), bowl(580, 700)]);
    expect(adj).not.toBeNull();
    expect(adj!.factor).toBeCloseTo(1.2, 1);
    expect(adj!.corrections).toBe(3);
  });
  it("ignores corrections outweighed by meals accepted as estimated", () => {
    const accepted = Array.from({ length: 5 }, () => bowl(600, 600));
    expect(personalAdjustment("Chicken bowl", [bowl(600, 760), bowl(600, 760), ...accepted])).toBeNull();
  });
  it("ignores unrelated meals and caps extreme factors", () => {
    expect(personalAdjustment("Pancakes", [bowl(600, 900), bowl(600, 900)])).toBeNull();
    expect(personalAdjustment("Chicken bowl", [bowl(300, 1200), bowl(300, 1500)])!.factor).toBe(1.6);
    expect(personalAdjustment("Chicken bowl", [bowl(900, 200), bowl(900, 100)])!.factor).toBe(0.6);
  });
});

describe("confidence score", () => {
  it("rises with history and a learned adjustment, staying within 1–10", () => {
    expect(finalConfidence(6, 0, false)).toBe(6);
    expect(finalConfidence(6, 1, false)).toBe(7);
    expect(finalConfidence(6, 3, true)).toBe(9);
    expect(finalConfidence(9.6, 5, true)).toBe(10);
    expect(finalConfidence(0, 0, false)).toBe(1);
    // History never hides a low score: an unclear photo is still unclear.
    expect(finalConfidence(3, 5, true)).toBe(3);
    expect(finalConfidence(Number.NaN, 0, false)).toBe(5);
    expect(similarCount("Chicken bowl", [bowl(1, 1), bowl(1, 1, "Toast")])).toBe(1);
  });
  it("maps old high/medium/low labels to scores", () => {
    expect(scoreFromLabel("high")).toBe(8);
    expect(scoreFromLabel("low")).toBe(3);
    expect(scoreFromLabel(null)).toBeNull();
  });
  it("shows a wider range for lower scores", () => {
    expect(calorieRange(550, 4)).toEqual({ low: 420, high: 680 });
    const r2 = calorieRange(550, 2);
    expect(r2.high - r2.low).toBeGreaterThan(680 - 420);
  });
});

describe("truncated coach replies", () => {
  it("cuts back to the last complete line and adds a note", () => {
    const text = "Breakfast: eggs (300 cal)\nLunch: chicken bowl (600 cal)\nDinner: salmon, rice and broc";
    const out = trimTruncatedReply(text);
    expect(out).toContain("Lunch: chicken bowl (600 cal)");
    expect(out).not.toContain("broc");
    expect(out.endsWith(TRUNCATION_NOTE)).toBe(true);
  });
  it("falls back to the last full sentence", () => {
    const out = trimTruncatedReply("Eat more protein today. Greek yogurt is a good snack. If you tell me your planned workouts for tomorrow, I can ad");
    expect(out.startsWith("Eat more protein today. Greek yogurt is a good snack.")).toBe(true);
    expect(out).not.toContain("I can ad");
  });
});

describe("Fuel Run access", () => {
  it("is off for everyone, admins included, unless switched on", () => {
    expect(runEnabledFor("super_admin")).toBe(false);
    expect(runEnabledFor("user")).toBe(false);
    process.env.FUEL_RUN_PUBLIC = "1";
    expect(runEnabledFor("user")).toBe(true);
    expect(runEnabledFor("super_admin")).toBe(true);
    delete process.env.FUEL_RUN_PUBLIC;
  });
});
