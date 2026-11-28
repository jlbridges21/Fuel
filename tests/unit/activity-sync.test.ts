import { describe, expect, it } from "vitest";
import { computeAdjustment, countedWorkouts, DEFAULT_ACTIVITY_SETTINGS, workoutNetKcal, type ActivitySettings, type WorkoutForAdjust } from "@/lib/activity/adjust";
import { parseActivities, parseDailies } from "@/lib/health/garmin";

const DATE = "2026-11-28";
const targets = { calories: 2700, protein_g: 200, carbs_g: 315, fat_g: 71 };
const S = (o: Partial<ActivitySettings> = {}): ActivitySettings => ({ ...DEFAULT_ACTIVITY_SETTINGS, primary_source: "garmin", mode: "wearable", eat_back_pct: 75, planned_adjust: true, macro_mode: "carbs_fats", ...o });
const KG = 94.8;
// The real 7-mile / 92-minute run as stored by the Garmin import.
const run: WorkoutForAdjust = { id: "g1", status: "completed", calories: 1001, calories_source: "imported", source: "garmin", activity: "running", duration_min: 92.1, logged_at: "2026-11-28T16:04:55Z" };
const day = (active: number | null) => ({ source: "garmin" as const, local_date: DATE, active_kcal: active, synced_at: "2026-11-28T17:42:00Z" });

describe("Garmin parsing (verified response shape)", () => {
  it("reads nested daily summary fields", () => {
    const [d] = parseDailies({ data: [{ calendarDate: DATE, includesActivityData: true, calories: { burnedResting: 1170, burnedActive: 915, burnedTotal: 2085 }, movement: { steps: { goal: 10300, value: 16095, distanceInMeters: 12238 } }, intensityMinutes: { goal: 150, moderate: 88, vigorous: 3 }, wellnessChronology: { endTimestampLocal: "2026-11-28T11:41:00.0" } }] });
    expect(d).toMatchObject({ date: DATE, active_kcal: 915, resting_kcal: 1170, total_kcal: 2085, steps: 16095, exercise_min: 91, distance_km: 12.238 });
  });
  it("missing metrics stay null, never 0", () => {
    const [d] = parseDailies({ data: [{ calendarDate: DATE, calories: {}, movement: { steps: {} } }] });
    expect(d.active_kcal).toBeNull();
    expect(d.steps).toBeNull();
  });
  it("uses the activity's local start date and gross calories", () => {
    const [w] = parseActivities([{ activityId: 25228059286, startTimeLocal: "2026-11-28 10:04:55", startTimeGMT: "2026-11-28 16:04:55", activityType: { typeKey: "running" }, distance: 11277.4, duration: 5525.3, calories: 1001 }]);
    expect(w).toMatchObject({ external_id: "25228059286", local_date: DATE, activity: "running", calories: 1001 });
    expect(w.duration_min).toBeCloseTo(92.1, 1);
    // Late-evening local activity stays on its local day even though UTC is the next day.
    const [late] = parseActivities([{ activityId: 2, startTimeLocal: "2026-11-28 21:30:00", startTimeGMT: "2026-11-29 03:30:00", activityType: { typeKey: "walking" }, duration: 600 }]);
    expect(late.local_date).toBe(DATE);
  });
});

describe("workout calories", () => {
  it("nets Garmin gross calories by resting energy for the duration", () => {
    const n = workoutNetKcal(run, KG);
    expect(n.basis).toBe("wearable_gross");
    expect(n.kcal).toBe(Math.round(1001 - (KG * 92.1) / 60)); // ≈ 855
  });
  it("override wins; estimates and manual entries are used as-is", () => {
    expect(workoutNetKcal({ ...run, override_kcal: 700 }, KG)).toMatchObject({ kcal: 700, basis: "override" });
    expect(workoutNetKcal({ id: "m", status: "completed", calories: 670, calories_source: "estimate", source: "manual" }, KG)).toMatchObject({ kcal: 670, basis: "estimate" });
    expect(workoutNetKcal({ id: "m", status: "completed", calories: 500, calories_source: "manual", source: "manual" }, KG)).toMatchObject({ kcal: 500, basis: "manual" });
  });
});

describe("activity adjustment (regression: 2026-11-28 run)", () => {
  it("automatic mode with NO all-day data still adjusts from the imported workout", () => {
    const a = computeAdjustment({ targets, settings: S(), date: DATE, imported: null, workouts: [run], bodyKg: KG });
    const net = Math.round(1001 - (KG * 92.1) / 60);
    expect(a.basis).toBe("workouts");
    expect(a.total).toBe(Math.round(net * 0.75));
    expect(a.adjusted.calories).toBe(2700 + a.total);
    expect(a.adjusted.protein_g).toBe(200); // protein unchanged
    expect(a.adjusted.carbs_g).toBe(Math.round(315 + (a.total * 0.7) / 4));
    expect(a.adjusted.fat_g).toBe(Math.round(71 + (a.total * 0.3) / 9));
  });
  it("automatic mode uses all-day active energy without adding the workout on top", () => {
    const a = computeAdjustment({ targets, settings: S(), date: DATE, imported: day(1050), workouts: [run], bodyKg: KG });
    expect(a.basis).toBe("all_day");
    expect(a.total).toBe(788); // 1050 × 75%
    expect(a.adjusted.calories).toBe(3488);
  });
  it("a lagging all-day summary never undercounts a synced workout", () => {
    const a = computeAdjustment({ targets, settings: S(), date: DATE, imported: day(200), workouts: [run], bodyKg: KG });
    expect(a.basis).toBe("workouts");
    expect(a.actual).toBe(Math.round(workoutNetKcal(run, KG).kcal! * 0.75));
  });
  it("baseline already in the goal is subtracted", () => {
    const a = computeAdjustment({ targets, settings: S({ baseline_kcal: 400 }), date: DATE, imported: day(1050), workouts: [], bodyKg: KG });
    expect(a.total).toBe(Math.round(650 * 0.75));
  });
  it("rest day keeps the base goal", () => {
    const a = computeAdjustment({ targets, settings: S(), date: DATE, imported: null, workouts: [], bodyKg: KG });
    expect(a.total).toBe(0);
    expect(a.adjusted).toEqual({ calories: 2700, protein_g: 200, carbs_g: 315, fat_g: 71 });
  });
  it("show-only mode never changes goals", () => {
    expect(computeAdjustment({ targets, settings: S({ mode: "fixed" }), date: DATE, imported: day(1050), workouts: [run], bodyKg: KG }).total).toBe(0);
  });
  it("calories-only macro mode leaves macros alone; custom can include protein", () => {
    const c = computeAdjustment({ targets, settings: S({ macro_mode: "calories" }), date: DATE, imported: day(1050), workouts: [], bodyKg: KG });
    expect(c.adjusted).toMatchObject({ protein_g: 200, carbs_g: 315, fat_g: 71 });
    const p = computeAdjustment({ targets, settings: S({ macro_mode: "custom", protein_pct: 20, carb_pct: 50, fat_pct: 30 }), date: DATE, imported: day(1000), workouts: [], bodyKg: KG });
    expect(p.extraProtein).toBe(Math.round((750 * 0.2) / 4));
  });
});

describe("planned workouts & duplicates", () => {
  const planned: WorkoutForAdjust = { id: "p1", status: "planned", calories: 670, calories_source: "estimate", source: "manual", activity: "running", duration_min: 60, logged_at: "2026-11-28T15:00:00Z" };
  it("a planned workout adjusts immediately and is labelled provisional", () => {
    const a = computeAdjustment({ targets, settings: S({ mode: "manual" }), date: DATE, imported: null, workouts: [planned], bodyKg: KG });
    expect(a.actual).toBe(0);
    expect(a.planned).toBe(Math.round(670 * 0.75));
    expect(a.provisional).toBe(true);
  });
  it("planned workouts don't count when the setting is off", () => {
    expect(computeAdjustment({ targets, settings: S({ mode: "manual", planned_adjust: false }), date: DATE, imported: null, workouts: [planned], bodyKg: KG }).total).toBe(0);
  });
  it("cancelling removes the provisional adjustment", () => {
    expect(computeAdjustment({ targets, settings: S({ mode: "manual" }), date: DATE, imported: null, workouts: [{ ...planned, status: "cancelled" }], bodyKg: KG }).total).toBe(0);
  });
  it("a plan matched to the imported run is replaced, not added", () => {
    const matched = { ...planned, status: "completed" as const, matched_entry_id: "g1" };
    const a = computeAdjustment({ targets, settings: S({ mode: "manual" }), date: DATE, imported: null, workouts: [matched, run], bodyKg: KG });
    expect(a.detail.workouts.map((w) => w.id)).toEqual(["g1"]);
    expect(a.planned).toBe(0);
  });
  it("if the import is excluded, the matched manual entry counts again", () => {
    const matched = { ...planned, status: "completed" as const, matched_entry_id: "g1" };
    expect(countedWorkouts([matched, { ...run, excluded: true }], "garmin").map((w) => w.id)).toEqual(["p1"]);
  });
  it("Garmin + Apple Health copies of one run are counted once", () => {
    const ah: WorkoutForAdjust = { ...run, id: "a1", source: "apple_health", calories: 860, logged_at: "2026-11-28T16:05:30Z" };
    expect(countedWorkouts([run, ah], "garmin").map((w) => w.id)).toEqual(["g1"]);
    expect(countedWorkouts([run, ah], "manual").map((w) => w.id)).toEqual(["g1"]);
  });
  it("a day override replaces the calculation", () => {
    const a = computeAdjustment({ targets, settings: S(), date: DATE, imported: day(1050), workouts: [run], bodyKg: KG, dayOverride: 400 });
    expect(a.basis).toBe("override");
    expect(a.total).toBe(300);
  });
  it("max daily adjustment caps the total", () => {
    const a = computeAdjustment({ targets, settings: S({ max_adjust_kcal: 500 }), date: DATE, imported: day(1050), workouts: [], bodyKg: KG });
    expect(a.total).toBe(500);
    expect(a.capped).toBe(true);
  });
});
