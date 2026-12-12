import { describe, expect, it } from "vitest";
import { classifySession, fuelingShift, isLongRun, type TrainingDay } from "@/lib/nutrition/fueling";
import { calorieFloor, proteinReferenceKg, recommendPlan, type PlanAnswers } from "@/lib/nutrition/plan";
import { parseDistanceKm, parseDurationMin, parseTrainingCalendar } from "@/lib/training/ical";

const man = { sex: "male" as const, ageYears: 35, heightCm: 180 };
const woman = { sex: "female" as const, ageYears: 30, heightCm: 163 };
const base: PlanAnswers = { goal: "maintain", weightKg: 85, dailyLife: "some", runDaysPerWeek: 0, liftDays: [], eatingStyle: "balanced" };
const ok = <T extends { ok: boolean }>(r: T) => {
  if (!r.ok) throw new Error("expected ok");
  return r as Extract<T, { ok: true }>;
};

describe("Change goal recommendations", () => {
  it("macros always add up to the calorie target and fiber/water are sensible", () => {
    for (const goal of ["lose", "maintain", "gain_muscle", "recomp", "performance"] as const) {
      for (const eatingStyle of ["balanced", "high_protein", "lower_carb"] as const) {
        const r = ok(recommendPlan({ ...base, goal, eatingStyle, runDaysPerWeek: 3, liftDays: [1, 3] }, man, { workoutsAddedDaily: false }));
        const kcal = r.targets.protein_g * 4 + r.targets.carbs_g * 4 + r.targets.fat_g * 9;
        expect(Math.abs(kcal - r.targets.calories)).toBeLessThanOrEqual(15);
        expect(r.targets.fiber_g).toBeGreaterThanOrEqual(25);
        expect(r.targets.fiber_g).toBeLessThanOrEqual(45);
        expect(r.targets.water_ml).toBeGreaterThanOrEqual(2000);
        expect(r.targets.fat_g * 9).toBeGreaterThanOrEqual(r.targets.calories * 0.2 - 10);
      }
    }
  });

  it("never recommends aggressively low calories", () => {
    const r = ok(recommendPlan({ ...base, goal: "lose", pace: "faster", weightKg: 55, dailyLife: "sitting" }, woman, { workoutsAddedDaily: true }));
    expect(r.targets.calories).toBeGreaterThanOrEqual(1200);
    expect(r.targets.calories).toBeGreaterThanOrEqual(Math.round(r.bmr / 10) * 10);
    expect(r.raisedToFloor).toBe(true);
    expect(calorieFloor("male", 1400)).toBe(1500);
    expect(calorieFloor("female", 1350)).toBe(1350);
  });

  it("caps weight loss at 1% of body weight per week and gives a timeline", () => {
    const r = ok(recommendPlan({ ...base, goal: "lose", pace: "faster", weightKg: 110, targetWeightKg: 95, dailyLife: "on_feet" }, man, { workoutsAddedDaily: true }));
    expect(-r.kgPerWeek).toBeLessThanOrEqual(1.1);
    expect(r.weeksToGoal).toBeGreaterThan(10);
    expect(r.targets.calories).toBeLessThan(r.maintenance);
  });

  it("doesn't count workouts twice when Point & Eat already adds them each day", () => {
    const withBonus = ok(recommendPlan({ ...base, runDaysPerWeek: 5, liftDays: [1, 3, 5] }, man, { workoutsAddedDaily: true }));
    const without = ok(recommendPlan({ ...base, runDaysPerWeek: 5, liftDays: [1, 3, 5] }, man, { workoutsAddedDaily: false }));
    expect(without.maintenance).toBeGreaterThan(withBonus.maintenance + 400);
  });

  it("sets protein by goal, more for lifters, using adjusted weight at high BMI", () => {
    const lose = ok(recommendPlan({ ...base, goal: "lose" }, man, { workoutsAddedDaily: true }));
    const maint = ok(recommendPlan(base, man, { workoutsAddedDaily: true }));
    expect(lose.targets.protein_g).toBeGreaterThan(maint.targets.protein_g);
    expect(proteinReferenceKg(140, 175)).toBeLessThan(110);
    expect(proteinReferenceKg(80, 180)).toBe(80);
    const lifter = ok(recommendPlan({ ...base, liftDays: [1, 3, 5] }, man, { workoutsAddedDaily: true }));
    expect(lifter.targets.protein_g).toBeGreaterThanOrEqual(Math.round(85 * 1.6) - 1);
  });

  it("gives regular runners at least 3 g/kg carbs and lower-carb eaters fewer carbs", () => {
    const runner = ok(recommendPlan({ ...base, goal: "performance", runDaysPerWeek: 5 }, man, { workoutsAddedDaily: true }));
    expect(runner.targets.carbs_g).toBeGreaterThanOrEqual(3 * 85 - 2);
    const low = ok(recommendPlan({ ...base, eatingStyle: "lower_carb" }, man, { workoutsAddedDaily: true }));
    const bal = ok(recommendPlan(base, man, { workoutsAddedDaily: true }));
    expect(low.targets.carbs_g).toBeLessThan(bal.targets.carbs_g);
  });

  it("refuses without a full profile or under 18", () => {
    expect(recommendPlan(base, { sex: "male", heightCm: 180 }, { workoutsAddedDaily: true }).ok).toBe(false);
    expect(recommendPlan(base, { ...man, ageYears: 16 }, { workoutsAddedDaily: true })).toEqual({ ok: false, reason: "under_18" });
  });
});

describe("Training-aware macros", () => {
  const day = (o: Partial<TrainingDay>): TrainingDay => ({ longRun: false, run: false, lift: false, labels: [], ...o });
  const m = { calories: 2700, protein_g: 160, carbs_g: 320, fat_g: 85 };
  const kcal = (s: { protein: number; carbs: number; fat: number }) => s.protein * 4 + s.carbs * 4 + s.fat * 9;

  it("adds carbs the day before a long run, from fat, keeping calories", () => {
    const s = fuelingShift(m, 80, day({}), day({ longRun: true, run: true }))!;
    expect(s.carbs).toBeGreaterThanOrEqual(55);
    expect(s.carbs).toBeLessThanOrEqual(90);
    expect(s.fat).toBeLessThan(0);
    expect(Math.abs(kcal(s))).toBeLessThanOrEqual(10);
    expect(s.reasons[0]).toMatch(/^Long run tomorrow · \+\d+ g carbs$/);
  });

  it("adds protein on lifting days, from carbs, keeping calories", () => {
    const s = fuelingShift(m, 80, day({ lift: true }), null)!;
    expect(s.protein).toBe(24);
    expect(s.carbs).toBe(-24);
    expect(kcal(s)).toBe(0);
  });

  it("handles lifting the day before a long run (protein then comes from fat)", () => {
    const s = fuelingShift(m, 80, day({ lift: true }), day({ longRun: true }))!;
    expect(s.carbs).toBeGreaterThan(0);
    expect(s.protein).toBeGreaterThan(0);
    expect(s.reasons).toHaveLength(2);
    expect(Math.abs(kcal(s))).toBeLessThanOrEqual(12);
  });

  it("never pushes fat below its minimum and does nothing on ordinary days", () => {
    const lean = { calories: 2000, protein_g: 150, carbs_g: 250, fat_g: 46 };
    const s = fuelingShift(lean, 75, null, day({ longRun: true }));
    expect(s === null || lean.fat_g + s.fat >= 45 - 1).toBe(true);
    expect(fuelingShift(m, 80, day({ run: true }), day({ run: true }))).toBeNull();
  });

  it("classifies sessions and long runs", () => {
    expect(classifySession("Long Run · 16km")).toEqual({ kind: "run", titledLong: true });
    expect(classifySession("Tempo run 8 km").kind).toBe("run");
    expect(classifySession("Upper body strength").kind).toBe("strength");
    expect(classifySession("Leg day at the gym").kind).toBe("strength");
    expect(classifySession("Rest day").kind).toBe("other");
    expect(isLongRun({ distanceKm: 18 })).toBe(true);
    expect(isLongRun({ durationMin: 80 })).toBe(true);
    expect(isLongRun({ distanceKm: 8, durationMin: 45 })).toBe(false);
  });
});

describe("Training calendar feed", () => {
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Test//EN",
    "BEGIN:VEVENT",
    "UID:a1",
    "DTSTART;VALUE=DATE:20261210",
    "SUMMARY:Long Run · 10 mi",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:a2",
    "DTSTART:20261211T130000Z",
    "DTEND:20261211T134500Z",
    "SUMMARY:Easy Run",
    "DESCRIPTION:Keep it conversational.\\n5 km at easy pace",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:a3",
    "DTSTART;TZID=America/Chicago:20261212T063000",
    "SUMMARY:Strength: lower body",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:a4",
    "DTSTART;VALUE=DATE:20261213",
    "SUMMARY:Intervals 6 x 400m",
    "DESCRIPTION:Total 1h 05m including warm-up",
    "STATUS:CANCELLED",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:old",
    "DTSTART;VALUE=DATE:20261101",
    "SUMMARY:Long Run",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  it("reads dated sessions with distance, duration and type, skipping cancelled and out-of-range events", () => {
    const s = parseTrainingCalendar(ics, { timeZone: "America/Chicago", fromDate: "2026-12-08", toDate: "2026-12-31" });
    expect(s.map((x) => x.uid)).toEqual(["a1", "a2", "a3"]);
    expect(s[0]).toMatchObject({ date: "2026-12-10", kind: "run", isLong: true, startAt: null });
    expect(s[0].distanceKm).toBeCloseTo(16.09, 1);
    expect(s[1]).toMatchObject({ date: "2026-12-11", kind: "run", isLong: false, distanceKm: 5, durationMin: 45 });
    expect(s[2]).toMatchObject({ date: "2026-12-12", kind: "strength" });
  });

  it("rejects things that aren't calendars and parses common text formats", () => {
    expect(() => parseTrainingCalendar("<html>nope</html>", { timeZone: "UTC", fromDate: "2000-01-01", toDate: "2100-01-01" })).toThrow("not_ical");
    expect(parseDistanceKm("Half marathon 21.1 km")).toBe(21.1);
    expect(parseDistanceKm("6 x 400m repeats")).toBeNull();
    expect(parseDurationMin("1h 30m easy")).toBe(90);
    expect(parseDurationMin("45 min tempo")).toBe(45);
    expect(parseDurationMin("10 mi")).toBeNull();
  });
});
