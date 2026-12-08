import { describe, expect, it } from "vitest";
import { goalSnapshotSchema, snapshotKey } from "@/lib/nutrition/goal-snapshot";

const base = {
  calories: 2700, protein_g: 200, carbs_g: 315, fat_g: 71, fiber_g: 38, water_ml: 3000,
  macro_mode: "grams", day_overrides: { "1": { calories: 3000 } }, weekly_budget_enabled: false, exercise_adjust_enabled: true,
  goal: "recomp", activity_level: "very", target_weight_kg: 93, adaptive_recommendations: true,
};

describe("goal history snapshots", () => {
  it("fills defaults for older snapshots", () => {
    const s = goalSnapshotSchema.parse({ calories: 2000, protein_g: 130, carbs_g: 220, fat_g: 65, fiber_g: null, water_ml: null });
    expect(s).toMatchObject({ goal: null, activity_level: null, target_weight_kg: null, adaptive_recommendations: true, day_overrides: {} });
  });

  it("treats equal versions as equal regardless of key order, nulls and empty day overrides", () => {
    const a = goalSnapshotSchema.parse(base);
    const b = goalSnapshotSchema.parse({ ...Object.fromEntries(Object.entries(base).reverse()), sugar_max_g: null, day_overrides: { "1": { calories: 3000 }, "2": {} } });
    expect(snapshotKey(a)).toBe(snapshotKey(b));
  });

  it("detects a change in any setting", () => {
    const a = snapshotKey(goalSnapshotSchema.parse(base));
    expect(snapshotKey(goalSnapshotSchema.parse({ ...base, protein_g: 201 }))).not.toBe(a);
    expect(snapshotKey(goalSnapshotSchema.parse({ ...base, adaptive_recommendations: false }))).not.toBe(a);
    expect(snapshotKey(goalSnapshotSchema.parse({ ...base, day_overrides: {} }))).not.toBe(a);
    expect(snapshotKey(goalSnapshotSchema.parse({ ...base, sodium_max_mg: 2300 }))).not.toBe(a);
  });
});
