import { describe, expect, it } from "vitest";
import { addDaysIso, localDateOf, mealTypeForHour, weekStartOf, zonedDateTimeToUtc } from "@/lib/dates";
import { exerciseAdjustment, goalForDate, targetsForDate, weeklyBudget, type GoalRow } from "@/lib/nutrition/goals";
import { ageFromBirthDate, calculateTargets, macroPercents, macrosFromPercent, mifflinStJeor } from "@/lib/nutrition/targets";
import { adaptiveRecommendation, loggingStreak, projectGoal, smoothWeights, summarizeDays, type DayStat } from "@/lib/nutrition/trends";

describe("Mifflin–St Jeor", () => {
  it("matches the published equations", () => {
    expect(mifflinStJeor("male", 80, 180, 30)).toBe(10 * 80 + 6.25 * 180 - 5 * 30 + 5);
    expect(mifflinStJeor("female", 60, 165, 40)).toBe(10 * 60 + 6.25 * 165 - 5 * 40 - 161);
  });
  it("computes conservative targets", () => {
    const r = calculateTargets({ sex: "male", ageYears: 30, heightCm: 180, weightKg: 80, activity: "moderate", goal: "lose", rateKgPerWeek: 0.5 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.bmr).toBe(1780);
    expect(r.tdee).toBe(2759);
    // 0.5 kg/wk ≈ 550 kcal deficit
    expect(r.targets.calories).toBe(2210);
    expect(r.targets.protein_g).toBe(144);
    expect(r.targets.protein_g * 4 + r.targets.carbs_g * 4 + r.targets.fat_g * 9).toBeCloseTo(r.targets.calories, -1);
  });
  it("caps aggressive deficits and enforces a calorie floor", () => {
    const r = calculateTargets({ sex: "female", ageYears: 60, heightCm: 150, weightKg: 50, activity: "sedentary", goal: "lose", rateKgPerWeek: 1 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.targets.calories).toBeGreaterThanOrEqual(1000);
    expect(r.tdee - r.targets.calories).toBeLessThanOrEqual(r.tdee * 0.25 + 10);
  });
  it("refuses minors and missing inputs", () => {
    expect(calculateTargets({ sex: "male", ageYears: 16, heightCm: 175, weightKg: 65, activity: "very", goal: "gain_muscle" })).toEqual({ ok: false, reason: "under_18" });
    expect(calculateTargets({ sex: null, ageYears: 30, heightCm: 175, weightKg: 65, activity: "very", goal: "maintain" })).toEqual({ ok: false, reason: "missing_inputs" });
  });
  it("computes age correctly around birthdays", () => {
    expect(ageFromBirthDate("1990-06-15", new Date("2026-06-14T12:00:00Z"))).toBe(35);
    expect(ageFromBirthDate("1990-06-15", new Date("2026-06-15T12:00:00Z"))).toBe(36);
  });
  it("macro percent helpers", () => {
    expect(macrosFromPercent(2000, 30, 40, 30)).toEqual({ protein_g: 150, carbs_g: 200, fat_g: 67 });
    const p = macroPercents(2000, 150, 200, 67);
    expect(p.protein + p.carbs + p.fat).toBeGreaterThanOrEqual(99);
  });
});

const goal = (over: Partial<GoalRow>): GoalRow => ({
  id: "g",
  effective_from: "2026-01-01",
  calories: 2000,
  protein_g: 150,
  carbs_g: 200,
  fat_g: 60,
  fiber_g: 30,
  water_ml: 2500,
  sugar_max_g: null,
  sat_fat_max_g: null,
  sodium_max_mg: null,
  cholesterol_max_mg: null,
  macro_mode: "grams",
  day_overrides: {},
  weekly_budget_enabled: false,
  exercise_adjust_enabled: false,
  ...over,
});

describe("historical goals", () => {
  const goals = [goal({ id: "a", effective_from: "2026-01-01", calories: 2000 }), goal({ id: "b", effective_from: "2026-03-01", calories: 2400 })];
  it("selects the version in effect on each date", () => {
    expect(goalForDate(goals, "2026-02-28")?.id).toBe("a");
    expect(goalForDate(goals, "2026-03-01")?.id).toBe("b");
    expect(goalForDate(goals, "2027-01-01")?.id).toBe("b");
  });
  it("falls back to the earliest goal for dates before any version", () => {
    expect(goalForDate(goals, "2025-06-01")?.id).toBe("a");
    expect(goalForDate([], "2026-01-01")).toBeNull();
  });
  it("applies day-of-week overrides", () => {
    const g = [goal({ day_overrides: { "6": { calories: 2800, carbs_g: 300 } } })];
    expect(targetsForDate(g, "2026-11-28")?.calories).toBe(2800); // Saturday
    expect(targetsForDate(g, "2026-11-28")?.protein_g).toBe(150);
    expect(targetsForDate(g, "2026-11-27")?.calories).toBe(2000); // Friday
  });
  it("weekly budget does not redistribute and averages only logged days", () => {
    const days = ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"].map((d, i) => ({ date: d, target: 2000, calories: i < 3 ? 2100 : null, logged: i < 3 }));
    const b = weeklyBudget(days, "2026-11-26");
    expect(b.weeklyTarget).toBe(14000);
    expect(b.consumed).toBe(6300);
    expect(b.averageDaily).toBe(2100);
    expect(b.plannedToDate).toBe(8000);
  });
  it("exercise adjustment is off by default and capped", () => {
    expect(exerciseAdjustment(false, 800)).toBe(0);
    expect(exerciseAdjustment(true, 800)).toBe(400);
    expect(exerciseAdjustment(true, 5000)).toBe(1000);
  });
});

describe("time zones & DST", () => {
  it("assigns local dates by the user's time zone", () => {
    // 2026-11-28 03:30 UTC is still Nov 27 in Chicago.
    expect(localDateOf("2026-11-28T03:30:00Z", "America/Chicago")).toBe("2026-11-27");
    expect(localDateOf("2026-11-28T03:30:00Z", "Europe/London")).toBe("2026-11-28");
  });
  it("converts local wall time across DST boundaries", () => {
    // US DST starts 2026-03-08. 8:00 local before/after differs by one UTC hour.
    expect(zonedDateTimeToUtc("2026-03-07", "08:00", "America/Chicago").toISOString()).toBe("2026-03-07T14:00:00.000Z");
    expect(zonedDateTimeToUtc("2026-03-09", "08:00", "America/Chicago").toISOString()).toBe("2026-03-09T13:00:00.000Z");
  });
  it("week math", () => {
    expect(weekStartOf("2026-11-27")).toBe("2026-11-23");
    expect(addDaysIso("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("meal type by hour", () => {
    expect(mealTypeForHour(8)).toBe("breakfast");
    expect(mealTypeForHour(12)).toBe("lunch");
    expect(mealTypeForHour(19)).toBe("dinner");
    expect(mealTypeForHour(23)).toBe("snack");
  });
});

const day = (date: string, over: Partial<DayStat> = {}): DayStat => ({
  date,
  logged: true,
  entries: 3,
  calories: 2000,
  protein_g: 150,
  carbs_g: 200,
  fat_g: 60,
  water_ml: 2000,
  target_calories: 2000,
  target_protein: 150,
  completed: false,
  ...over,
});

describe("trends", () => {
  it("averages only logged days", () => {
    const s = summarizeDays([day("2026-11-01"), day("2026-11-02", { logged: false, entries: 0, calories: null, protein_g: null, carbs_g: null, fat_g: null, water_ml: 0 }), day("2026-11-03", { calories: 2200, protein_g: 120 })]);
    expect(s.loggedDays).toBe(2);
    expect(s.avgCalories).toBe(2100);
    expect(s.proteinHitDays).toBe(1);
    expect(s.calorieAdherence).toBe(1);
  });
  it("streak counts consecutive days, tolerating an unlogged today", () => {
    const logged = new Set(["2026-11-24", "2026-11-25", "2026-11-26"]);
    expect(loggingStreak(logged, "2026-11-27")).toBe(3);
    expect(loggingStreak(new Set([...logged, "2026-11-27"]), "2026-11-27")).toBe(4);
    expect(loggingStreak(new Set(["2026-11-20"]), "2026-11-27")).toBe(0);
  });
  it("smooths weights and averages same-day weigh-ins", () => {
    const s = smoothWeights([
      { date: "2026-11-01", weight_kg: 80 },
      { date: "2026-11-01", weight_kg: 82 },
      { date: "2026-11-02", weight_kg: 90 },
    ]);
    expect(s[0].weight_kg).toBe(81);
    expect(s[1].trend).toBeCloseTo(81 + 0.1 * 9);
  });
  it("projects a goal range only with sufficient consistent data", () => {
    const pts = Array.from({ length: 30 }, (_, i) => ({ date: addDaysIso("2026-10-01", i), weight_kg: 90 - i * 0.07 }));
    const sm = smoothWeights(pts);
    const p = projectGoal(sm, 85);
    expect(p.status).toBe("ok");
    expect(projectGoal(sm.slice(0, 3), 85).status).toBe("insufficient");
    expect(projectGoal(sm, 95).status).toBe("wrong_direction");
    expect(projectGoal(sm, null).status).toBe("no_target");
  });
  it("adaptive recommendation requires enough data and suggests modest changes", () => {
    const days = Array.from({ length: 28 }, (_, i) => day(addDaysIso("2026-10-30", i)));
    const flat = smoothWeights(Array.from({ length: 28 }, (_, i) => ({ date: addDaysIso("2026-10-30", i), weight_kg: 75 + (i % 2) * 0.2 })));
    const rec = adaptiveRecommendation({ goal: "gain_muscle", currentCalories: 2800, smoothed: flat, weighIns: 28, days, rateKgPerWeek: 0.25, sex: "male" });
    expect(rec?.proposedCalories).toBe(2950);
    // Too few weigh-ins → no recommendation
    expect(adaptiveRecommendation({ goal: "gain_muscle", currentCalories: 2800, smoothed: flat, weighIns: 3, days, rateKgPerWeek: 0.25, sex: "male" })).toBeNull();
    // Inconsistent logging → no recommendation
    const sparse = days.map((d, i) => (i % 2 ? { ...d, logged: false } : d));
    expect(adaptiveRecommendation({ goal: "gain_muscle", currentCalories: 2800, smoothed: flat, weighIns: 28, days: sparse, rateKgPerWeek: 0.25, sex: "male" })).toBeNull();
  });
});
