import { describe, expect, it } from "vitest";
import { computeAdjustment, countedWorkouts, DEFAULT_ACTIVITY_SETTINGS, type WorkoutForAdjust } from "@/lib/activity/adjust";
import { activityFromName } from "@/lib/activity/exercise";
import { duplicateConfidence, findDuplicatePairs, type ReconcileWorkout } from "@/lib/activity/reconcile";

const D = "2026-11-28";
const w = (o: Partial<ReconcileWorkout>): ReconcileWorkout => ({ id: Math.random().toString(36).slice(2), activity: "running", status: "completed", source: "manual", local_date: D, logged_at: `${D}T17:45:00Z`, duration_min: 100, distance_km: 16, calories: 800, ...o });
const ahRun = w({ id: "ah", source: "apple_health", logged_at: `${D}T16:00:00Z`, duration_min: 102, distance_km: 16.3, calories: 830 });

describe("duplicate detection", () => {
  it("manual 100-min run logged after a 102-min Apple Health run → high confidence", () => {
    expect(duplicateConfidence(w({}), ahRun).confidence).toBe("high");
  });
  it("similar but less certain numbers → ask the user", () => {
    expect(duplicateConfidence(w({ duration_min: 80, distance_km: null }), ahRun).confidence).toBe("uncertain");
    expect(duplicateConfidence(w({ duration_min: null, distance_km: null }), ahRun).confidence).toBe("uncertain");
  });
  it("two genuinely separate runs the same day → not duplicates", () => {
    expect(duplicateConfidence(w({ duration_min: 30, distance_km: 5, logged_at: `${D}T23:00:00Z` }), ahRun).confidence).toBe("none");
  });
  it("different activity or day → not duplicates", () => {
    expect(duplicateConfidence(w({ activity: "cycling" }), ahRun).confidence).toBe("none");
    expect(duplicateConfidence(w({ local_date: "2026-11-27" }), ahRun).confidence).toBe("none");
  });
  it("a planned workout is replaced by the imported one even if the numbers differ", () => {
    expect(duplicateConfidence(w({ status: "planned", duration_min: 60, distance_km: 8 }), ahRun).confidence).toBe("high");
  });
  it("pairs each record once, best match first, and never re-proposes settled pairs", () => {
    const m1 = w({ id: "m1" });
    const m2 = w({ id: "m2", duration_min: 30, distance_km: 5, logged_at: `${D}T23:00:00Z` });
    const pairs = findDuplicatePairs([m1, m2, ahRun], [], "manual");
    expect(pairs.map((p) => [p.manual.id, p.imported.id, p.confidence])).toEqual([["m1", "ah", "high"]]);
    expect(findDuplicatePairs([m1, ahRun], [{ manual_id: "m1", imported_id: "ah" }], "manual")).toHaveLength(0);
  });
  it("excluded or cancelled records aren't matched", () => {
    expect(findDuplicatePairs([w({ id: "m", status: "cancelled" }), ahRun], [], "manual")).toHaveLength(0);
    expect(findDuplicatePairs([w({ id: "m" }), { ...ahRun, excluded: true }], [], "manual")).toHaveLength(0);
  });
  it("maps provider activity names", () => {
    expect(activityFromName("HKWorkoutActivityTypeRunning")).toBe("running");
    expect(activityFromName("Outdoor Walk")).toBe("walking");
    expect(activityFromName("Yoga")).toBe("other");
  });
});

describe("counting after reconciliation", () => {
  const settings = { ...DEFAULT_ACTIVITY_SETTINGS, primary_source: "apple_health" as const, mode: "manual" as const, eat_back_pct: 100 };
  const targets = { calories: 2700, protein_g: 200, carbs_g: 300, fat_g: 80 };
  const manual: WorkoutForAdjust = { id: "m1", status: "completed", calories: 800, calories_source: "estimate", source: "manual", activity: "running" };
  const ah: WorkoutForAdjust = { id: "ah", status: "completed", calories: 830, calories_source: "imported", source: "apple_health", activity: "running" };
  it("linked manual + Apple Health run counts once (the watch's number)", () => {
    const a = computeAdjustment({ targets, settings, date: D, imported: null, workouts: [{ ...manual, matched_entry_id: "ah" }, ah] });
    expect(a.total).toBe(830);
  });
  it("keep manual: import excluded, manual counts", () => {
    expect(computeAdjustment({ targets, settings, date: D, imported: null, workouts: [manual, { ...ah, excluded: true }] }).total).toBe(800);
  });
  it("keep both: both count", () => {
    expect(computeAdjustment({ targets, settings, date: D, imported: null, workouts: [manual, ah] }).total).toBe(1630);
  });
  it("a manual entry linked to a non-primary import still counts (nothing is lost)", () => {
    expect(countedWorkouts([{ ...manual, matched_entry_id: "ah" }, ah], "garmin").map((x) => x.id)).toEqual(["m1"]);
  });
  it("keep both never lets workouts stack on top of all-day energy", () => {
    const a = computeAdjustment({ targets, settings: { ...settings, mode: "wearable" }, date: D, imported: { source: "apple_health", local_date: D, active_kcal: 1200, synced_at: "" }, workouts: [manual, ah] });
    expect(a.total).toBe(1630); // max(1200, 1630) — workouts larger here, never 1200 + 1630
    const b = computeAdjustment({ targets, settings: { ...settings, mode: "wearable" }, date: D, imported: { source: "apple_health", local_date: D, active_kcal: 1900, synced_at: "" }, workouts: [manual, ah] });
    expect(b.total).toBe(1900);
  });
});
