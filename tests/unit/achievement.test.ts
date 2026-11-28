import { describe, expect, it } from "vitest";
import { scoreDay, type DayInput } from "@/lib/health-score";
import { bandedCalorieRatio, dayAchievement } from "@/lib/nutrition/achievement";

const base = { date: "2026-11-25", today: "2026-11-27", entries: 4, target: 2500, markedComplete: false };

describe("daily goal achievement", () => {
  it("future days have no indicator; today is in progress until marked done", () => {
    expect(dayAchievement({ ...base, date: "2026-11-28", goal: "lose", consumed: 0 })).toBe("future");
    expect(dayAchievement({ ...base, date: "2026-11-27", goal: "lose", consumed: 3500 })).toBe("in_progress");
    expect(dayAchievement({ ...base, date: "2026-11-27", goal: "lose", consumed: 2450, markedComplete: true })).toBe("met");
  });
  it("muscle gain: undereating is not green", () => {
    expect(dayAchievement({ ...base, goal: "gain_muscle", consumed: 2300 })).toBe("missed"); // 92%
    expect(dayAchievement({ ...base, goal: "gain_muscle", consumed: 2600 })).toBe("met"); // 104%
    expect(dayAchievement({ ...base, goal: "gain_muscle", consumed: 2900 })).toBe("missed"); // 116%
  });
  it("weight loss: slight under is fine, excessive under or over is not", () => {
    expect(dayAchievement({ ...base, goal: "lose", consumed: 2300 })).toBe("met"); // 92%
    expect(dayAchievement({ ...base, goal: "lose", consumed: 2000, markedComplete: true })).toBe("missed"); // 80%
    expect(dayAchievement({ ...base, goal: "lose", consumed: 2650 })).toBe("missed"); // 106%
  });
  it("maintenance is symmetric; recomp and performance have their own bands", () => {
    expect(dayAchievement({ ...base, goal: "maintain", consumed: 2350 })).toBe("met");
    expect(dayAchievement({ ...base, goal: "maintain", consumed: 2650 })).toBe("met");
    expect(dayAchievement({ ...base, goal: "recomp", consumed: 2650 })).toBe("missed");
    expect(dayAchievement({ ...base, goal: "performance", consumed: 2700 })).toBe("met");
  });
  it("no data or clearly incomplete logging is gray, not red", () => {
    expect(dayAchievement({ ...base, goal: "lose", consumed: null, entries: 0 })).toBe("insufficient");
    expect(dayAchievement({ ...base, goal: "lose", consumed: 600 })).toBe("insufficient"); // 24%, not marked done
    expect(dayAchievement({ ...base, goal: "lose", consumed: 600, markedComplete: true })).toBe("missed");
    expect(dayAchievement({ ...base, goal: "lose", consumed: 2400, target: null })).toBe("insufficient");
  });
  it("uses the (activity-adjusted) target it is given", () => {
    expect(dayAchievement({ ...base, goal: "gain_muscle", consumed: 3100, target: 3138 })).toBe("met");
    expect(dayAchievement({ ...base, goal: "gain_muscle", consumed: 3100, target: 2800 })).toBe("missed");
  });
  it("Health Score calories reuse the same goal bands", () => {
    expect(bandedCalorieRatio(0.92, "lose")).toBe(1);
    expect(bandedCalorieRatio(0.92, "gain_muscle")).toBeLessThan(1);
    const d: DayInput = {
      date: "2026-11-25",
      status: "complete",
      goal: "gain_muscle",
      totals: { calories: 2300, protein_g: 180, carbs_g: 300, fat_g: 90, fiber_g: 35, sat_fat_g: null, sodium_mg: null, fiberKnown: true },
      targets: { calories: 2500, protein_g: 180, carbs_g: 300, fat_g: 90, fiber_g: 35, water_ml: null, sat_fat_max_g: null, sodium_max_mg: null },
      water_ml: 0,
      tracksWater: false,
      plan: null,
      workoutsPlanned: 0,
      workoutsCompleted: 0,
      weight: { score: null, text: "" },
    };
    const gain = scoreDay(d).components.find((c) => c.key === "calories")!.score!;
    const lose = scoreDay({ ...d, goal: "lose" }).components.find((c) => c.key === "calories")!.score!;
    expect(lose).toBe(100);
    expect(gain).toBeLessThan(lose);
  });
});
