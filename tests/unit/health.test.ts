import { describe, expect, it } from "vitest";
import { computeAdjustment, DEFAULT_ACTIVITY_SETTINGS, matchWorkout, settingsForDate, suggestBaseline, type ActivitySettings, type WorkoutForAdjust } from "@/lib/activity/adjust";
import { estimateWorkout } from "@/lib/activity/exercise";
import { assessWeightTrend, closeness, periodScore, reachScore, scoreDay, type DayInput } from "@/lib/health-score";
import { goalProgress, isUnusualWeight, weightStats } from "@/lib/weight";
import { addDaysIso } from "@/lib/dates";

process.env.FUEL_ENCRYPTION_KEY = "a".repeat(64);

const targets = { calories: 2800, protein_g: 180, carbs_g: 300, fat_g: 90 };
const S = (over: Partial<ActivitySettings>): ActivitySettings => ({ ...DEFAULT_ACTIVITY_SETTINGS, ...over });
const imported = (kcal: number | null, date = "2026-11-27") => ({ source: "garmin" as const, local_date: date, active_kcal: kcal, synced_at: "2026-11-27T20:00:00Z" });
const wo = (over: Partial<WorkoutForAdjust>): WorkoutForAdjust => ({ id: Math.random().toString(), status: "completed", calories: 300, source: "manual", ...over });

describe("exercise estimation (deterministic)", () => {
  it("running by distance ≈ 1 kcal/kg/km minus resting", () => {
    const e = estimateWorkout({ activity: "running", weightKg: 80, distanceKm: 8.0467 }); // 5 miles
    // gross 643.7, resting 80 kg × 0.805 h = 64.4 → net ≈ 579
    expect(e?.kcal).toBe(580);
    expect(e?.method).toBe("running_distance");
    expect(e!.low).toBeLessThan(e!.kcal);
  });
  it("MET method uses net (MET − 1)", () => {
    const e = estimateWorkout({ activity: "strength", weightKg: 80, durationMin: 45, intensity: "moderate" });
    // (5−1) × 3.5 × 80 / 200 × 45 = 252
    expect(e?.kcal).toBe(250);
    expect(e?.met).toBe(5);
  });
  it("cycling uses speed when distance and duration are known", () => {
    const e = estimateWorkout({ activity: "cycling", weightKg: 70, durationMin: 60, distanceKm: 24 });
    expect(e?.met).toBe(10);
  });
  it("never invents body weight", () => {
    expect(estimateWorkout({ activity: "running", weightKg: null, distanceKm: 5 })).toBeNull();
    expect(estimateWorkout({ activity: "strength", weightKg: 80 })).toBeNull();
  });
  it("estimate scales with current body weight", () => {
    const a = estimateWorkout({ activity: "hiit", weightKg: 60, durationMin: 30 })!;
    const b = estimateWorkout({ activity: "hiit", weightKg: 90, durationMin: 30 })!;
    expect(b.kcal).toBeGreaterThan(a.kcal);
  });
});

describe("activity adjustment engine", () => {
  it("fixed mode never changes goals", () => {
    const a = computeAdjustment({ targets, settings: S({ mode: "fixed" }), date: "2026-11-27", imported: imported(900), workouts: [wo({})] });
    expect(a.total).toBe(0);
    expect(a.adjusted.calories).toBe(2800);
  });
  it("matches the spec example (2800, 650 active, 200 baseline, 75%) → +338", () => {
    const a = computeAdjustment({ targets, settings: S({ mode: "wearable", primary_source: "garmin", baseline_kcal: 200, eat_back_pct: 75 }), date: "2026-11-27", imported: imported(650), workouts: [] });
    expect(a.total).toBe(338);
    expect(a.adjusted.calories).toBe(3138);
  });
  it("never negative; inactivity doesn't lower the goal", () => {
    const a = computeAdjustment({ targets, settings: S({ mode: "wearable", primary_source: "garmin", baseline_kcal: 500, eat_back_pct: 100 }), date: "2026-11-27", imported: imported(120), workouts: [] });
    expect(a.total).toBe(0);
    expect(a.adjusted.calories).toBe(2800);
  });
  it("ignores data from another day or a non-primary source", () => {
    const s = S({ mode: "wearable", primary_source: "garmin", eat_back_pct: 100 });
    expect(computeAdjustment({ targets, settings: s, date: "2026-11-27", imported: imported(800, "2026-11-26"), workouts: [] }).total).toBe(0);
    expect(computeAdjustment({ targets, settings: s, date: "2026-11-27", imported: { ...imported(800), source: "apple_health" }, workouts: [] }).total).toBe(0);
  });
  it("wearable mode doesn't add manual completed workouts on top of all-day energy", () => {
    const a = computeAdjustment({ targets, settings: S({ mode: "wearable", primary_source: "garmin", eat_back_pct: 100 }), date: "2026-11-27", imported: imported(600), workouts: [wo({ calories: 500 })] });
    expect(a.total).toBe(600);
  });
  it("planned workout is provisional and replaced (not added) once completed", () => {
    const s = S({ mode: "manual", eat_back_pct: 50 });
    const planned = computeAdjustment({ targets, settings: s, date: "d", imported: null, workouts: [wo({ status: "planned", calories: 650 })] });
    expect(planned.total).toBe(325);
    expect(planned.planned).toBe(325);
    expect(planned.provisional).toBe(true);
    const done = computeAdjustment({ targets, settings: s, date: "d", imported: null, workouts: [wo({ status: "completed", calories: 600 })] });
    expect(done.total).toBe(300);
    expect(done.provisional).toBe(false);
    const cancelled = computeAdjustment({ targets, settings: s, date: "d", imported: null, workouts: [wo({ status: "cancelled", calories: 650 })] });
    expect(cancelled.total).toBe(0);
  });
  it("wearable + planned uses projected end-of-day, not double", () => {
    const a = computeAdjustment({ targets, settings: S({ mode: "wearable", primary_source: "garmin", baseline_kcal: 200, eat_back_pct: 100 }), date: "2026-11-27", imported: imported(300), workouts: [wo({ status: "planned", calories: 500 })] });
    expect(a.actual).toBe(100);
    expect(a.total).toBe(600); // max(0, 300 + 500 − 200)
  });
  it("manual workouts matched to an imported workout aren't counted again", () => {
    const a = computeAdjustment({ targets, settings: S({ mode: "manual", eat_back_pct: 100 }), date: "d", imported: null, workouts: [wo({ calories: 400, matched_entry_id: "x" }), wo({ id: "x", calories: 400, source: "garmin" })] });
    expect(a.total).toBe(400);
  });
  it("respects workout allowance and daily maximum", () => {
    const a = computeAdjustment({ targets, settings: S({ mode: "manual", eat_back_pct: 100, workout_allowance_kcal: 250, max_adjust_kcal: 300 }), date: "d", imported: null, workouts: [wo({ calories: 900 })] });
    expect(a.total).toBe(300);
    expect(a.capped).toBe(true);
  });
  it("macro allocation 70/30 keeps protein", () => {
    const a = computeAdjustment({ targets, settings: S({ mode: "manual", eat_back_pct: 100, macro_mode: "carbs_fats" }), date: "d", imported: null, workouts: [wo({ calories: 400 })] });
    expect(a.extraCarbs).toBe(70); // 400 × 0.7 / 4
    expect(a.extraFat).toBe(13); // 400 × 0.3 / 9
    expect(a.adjusted.protein_g).toBe(180);
    const c = computeAdjustment({ targets, settings: S({ mode: "manual", eat_back_pct: 100, macro_mode: "carbs" }), date: "d", imported: null, workouts: [wo({ calories: 400 })] });
    expect(c.extraCarbs).toBe(100);
    expect(c.extraFat).toBe(0);
  });
  it("historical days use the settings version in effect then", () => {
    const versions = [S({ effective_from: "2026-01-01", mode: "fixed" }), S({ effective_from: "2026-11-20", mode: "manual", eat_back_pct: 50 })];
    expect(settingsForDate(versions, "2026-11-01").mode).toBe("fixed");
    expect(settingsForDate(versions, "2026-11-25").mode).toBe("manual");
    expect(settingsForDate([], "2026-11-25").mode).toBe("fixed");
  });
  it("only suggests a baseline when Point & Eat calculated the goal", () => {
    expect(suggestBaseline("moderate", "calculated")).toBe(550);
    expect(suggestBaseline("moderate", "manual")).toBeNull();
  });
  it("matches planned and imported workouts conservatively", () => {
    const p = { activity: "running", local_date: "d", logged_at: "2026-11-27T13:00:00Z", duration_min: 50, distance_km: 8 };
    expect(matchWorkout(p, { ...p, logged_at: "2026-11-27T14:30:00Z", distance_km: 8.2 })).toBe("match");
    expect(matchWorkout(p, { ...p, distance_km: 3 })).toBe("uncertain");
    expect(matchWorkout(p, { ...p, activity: "cycling" })).toBe("none");
  });
});

const dayInput = (over: Partial<DayInput>): DayInput => ({
  date: "2026-11-26",
  status: "complete",
  totals: { calories: 2800, protein_g: 180, carbs_g: 300, fat_g: 90, fiber_g: 35, sat_fat_g: null, sodium_mg: null, fiberKnown: true },
  targets: { calories: 2800, protein_g: 180, carbs_g: 300, fat_g: 90, fiber_g: 35, water_ml: 3000, sat_fat_max_g: null, sodium_max_mg: null },
  water_ml: 3000,
  tracksWater: true,
  plan: "rest",
  workoutsPlanned: 0,
  workoutsCompleted: 0,
  weight: { score: 100, text: "" },
  ...over,
});

describe("Health Score", () => {
  it("perfect alignment = 100 with full coverage", () => {
    const s = scoreDay(dayInput({}));
    expect(s.overall).toBe(100);
    expect(s.coverage).toBe(1);
    expect(s.provisional).toBe(false);
  });
  it("penalizes both under- and over-eating smoothly", () => {
    expect(closeness(1)).toBe(100);
    expect(closeness(1.1)).toBe(90);
    expect(closeness(0.9)).toBe(90);
    expect(closeness(1.2)).toBe(70);
    expect(closeness(0.5)).toBe(15);
  });
  it("no reward for excess protein/water beyond targets", () => {
    expect(reachScore(1)).toBe(100);
    expect(reachScore(1.8)).toBe(100);
    expect(reachScore(2.5)).toBe(90);
    expect(reachScore(0.45)).toBe(50);
  });
  it("missing data is not zero — components are excluded and re-weighted", () => {
    const s = scoreDay(dayInput({ tracksWater: false, plan: null, weight: { score: null, text: "" } }));
    expect(s.components.find((c) => c.key === "hydration")?.status).toBe("not_assessed");
    expect(s.overall).toBe(100);
    expect(s.coverage).toBeCloseTo(0.7);
  });
  it("too little coverage → no overall score", () => {
    const s = scoreDay(dayInput({ tracksWater: false, plan: null, weight: { score: null, text: "" }, targets: { ...dayInput({}).targets!, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: null } }));
    expect(s.overall).toBeNull();
  });
  it("in-progress day doesn't penalize unfinished targets", () => {
    const s = scoreDay(dayInput({ status: "in_progress", totals: { calories: 500, protein_g: 30, carbs_g: 60, fat_g: 15, fiber_g: 5, sat_fat_g: null, sodium_mg: null, fiberKnown: true }, water_ml: 500 }));
    expect(s.components.find((c) => c.key === "calories")?.status).toBe("pending");
    expect(s.components.find((c) => c.key === "protein")?.status).toBe("pending");
    expect(s.provisional).toBe(true);
    expect(s.overall).toBeNull(); // not enough finalized information yet
  });
  it("rest days are aligned; planned-but-missed workouts are not failures in progress", () => {
    expect(scoreDay(dayInput({ plan: "rest" })).components.find((c) => c.key === "activity")?.score).toBe(100);
    expect(scoreDay(dayInput({ plan: "workout", workoutsCompleted: 1 })).components.find((c) => c.key === "activity")?.score).toBe(100);
    expect(scoreDay(dayInput({ status: "in_progress", plan: "workout" })).components.find((c) => c.key === "activity")?.status).toBe("pending");
  });
  it("weight trend is goal-relative", () => {
    expect(assessWeightTrend("gain_muscle", 0.25, true).score).toBe(100);
    expect(assessWeightTrend("lose", 0.25, true).score).toBe(35);
    expect(assessWeightTrend("lose", -0.4, true).score).toBe(100);
    expect(assessWeightTrend("lose", -1.5, true).score).toBe(70); // faster isn't better
    expect(assessWeightTrend("recomp", -0.2, true).score).toBeNull();
    expect(assessWeightTrend("lose", -0.4, false).score).toBeNull();
  });
  it("period score ignores unlogged and in-progress days", () => {
    const days = [scoreDay(dayInput({})), scoreDay(dayInput({ status: "not_logged" })), scoreDay(dayInput({ status: "in_progress" }))];
    expect(periodScore(days)).toMatchObject({ score: 100, days: 1 });
  });
});

describe("weight analytics", () => {
  const ws = Array.from({ length: 30 }, (_, i) => ({ local_date: addDaysIso("2026-10-01", i), weight_kg: 95 - i * 0.05 }));
  it("computes range statistics", () => {
    const s = weightStats(ws, "2026-10-01", "2026-10-30");
    expect(s.days).toBe(30);
    expect(s.change).toBeCloseTo(-1.45, 5);
    expect(s.high).toBe(95);
    expect(s.weeklyRate).toBeLessThan(0);
  });
  it("averages same-day weigh-ins and ignores excluded ones", () => {
    const s = weightStats([{ local_date: "2026-10-01", weight_kg: 90 }, { local_date: "2026-10-01", weight_kg: 92 }, { local_date: "2026-10-02", weight_kg: 50, excluded: true }], "2026-10-01", "2026-10-02");
    expect(s.days).toBe(1);
    expect(s.start).toBe(91);
    expect(s.weeklyRate).toBeNull();
  });
  it("goal progress works for loss, gain and maintenance", () => {
    expect(goalProgress(100, 95, 90, "lose").pct).toBe(50);
    expect(goalProgress(70, 72, 75, "gain_muscle").pct).toBeCloseTo(40);
    expect(goalProgress(80, 80.8, null, "maintain")).toMatchObject({ kind: "maintenance", withinRange: true });
  });
  it("flags likely typos gently", () => {
    expect(isUnusualWeight(85, [{ local_date: "2026-10-01", weight_kg: 95 }], "2026-10-03")).toBe(true);
    expect(isUnusualWeight(94.2, [{ local_date: "2026-10-01", weight_kg: 95 }], "2026-10-03")).toBe(false);
  });
});

describe("integrations helpers", async () => {
  const { parseDailies, parseWeights, parseActivities } = await import("@/lib/health/garmin");
  const { encrypt, decrypt, newPairingCode, normalizePairingCode } = await import("@/lib/health/crypto");
  it("parses Garmin daily summaries tolerantly; unknown stays null", () => {
    const rows = parseDailies({ data: [{ calendarDate: "2026-11-27", activeKilocalories: 650, bmrKilocalories: 1900, totalSteps: 8426 }, { calendarDate: "2026-11-26", steps: 100 }] });
    expect(rows[0]).toMatchObject({ date: "2026-11-27", active_kcal: 650, resting_kcal: 1900, total_kcal: 2550, steps: 8426 });
    expect(rows[1].active_kcal).toBeNull();
  });
  it("parses Garmin weights in grams and activities", () => {
    expect(parseWeights({ dateWeightList: [{ samplePk: 1, date: 1795800000000, weight: 81200 }] })[0].weight_kg).toBeCloseTo(81.2);
    const a = parseActivities([{ activityId: 9, activityType: { typeKey: "running" }, startTimeGMT: "2026-11-27 13:00:00", duration: 3000, distance: 8000, calories: 600 }]);
    expect(a[0]).toMatchObject({ activity: "running", duration_min: 50, distance_km: 8 });
  });
  it("encrypts credentials (AES-GCM) and pairing codes normalize", () => {
    const c = encrypt("secret-key");
    expect(c).not.toContain("secret");
    expect(decrypt(c)).toBe("secret-key");
    const code = newPairingCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(normalizePairingCode(code.toLowerCase().replace("-", " "))).toBe(code);
  });
});

describe("extractSyncToken", () => {
  it("accepts the token however Shortcuts formats the header", async () => {
    const { extractSyncToken, newSyncToken } = await import("@/lib/health/crypto");
    const t = newSyncToken();
    for (const h of [`Bearer ${t}`, `Bearer${t}`, `bearer ${t}\n`, `Bearer "${t}"`, `Bearer  ${t}\r\n`]) expect(extractSyncToken(h)).toBe(t);
    expect(extractSyncToken("Bearer ")).toBeNull();
    expect(extractSyncToken(null)).toBeNull();
    expect(extractSyncToken("Bearer fhs_short")).toBeNull();
  });
});
