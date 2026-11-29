import { describe, expect, it } from "vitest";
import { evaluate, findMoveSlot, notFeelingChanges, pauseChanges, resumeChanges, reverseChanges, vacationChanges, type EvalContext, type PlanWorkout } from "@/lib/run/adapt";
import { adherence, aerobicTrend, easyPaceTrend, intervalAnalysis, matchConfidence, pairActivities, recordEfforts, sessionLoad, trainingLoad, weeklySeries, weightedPace } from "@/lib/run/analytics";
import { plansIcs, workoutsCsv } from "@/lib/run/export";
import { estimateMaxHr, hrRangeFor, hrZones } from "@/lib/run/intensity";
import { equivalentTime, estimateFitness, pacesFromIndex, performanceIndex, predictRace, targetOptions } from "@/lib/run/performance";
import { fuelingGuidance, pacingPlan, recoveryDays } from "@/lib/run/race";
import { formatDuration, formatPace, formatTimeDigits, paceFrom, parseDuration, parsePace, treadmillSpeed } from "@/lib/run/units";
import { computeTotals } from "@/lib/run/workout-model";
import * as W from "@/lib/run/workouts";

describe("units", () => {
  it("auto-formats typed time digits as h:mm:ss", () => {
    expect(formatTimeDigits("2")).toBe("2");
    expect(formatTimeDigits("250")).toBe("2:50");
    expect(formatTimeDigits("2501")).toBe("25:01");
    expect(formatTimeDigits("25015")).toBe("2:50:15");
    expect(formatTimeDigits("1:59:00")).toBe("1:59:00");
    expect(formatTimeDigits("0:45:00")).toBe("45:00");
    expect(formatTimeDigits("2:50:1")).toBe("25:01"); // backspace re-flows
    expect(formatTimeDigits("")).toBe("");
    expect(parseDuration(formatTimeDigits("25015"))).toBe(2 * 3600 + 50 * 60 + 15);
  });
  it("parses and formats durations", () => {
    expect(parseDuration("1:23:45")).toBe(5025);
    expect(parseDuration("23:45")).toBe(1425);
    expect(parseDuration("45")).toBe(2700);
    expect(parseDuration("1h 20m")).toBe(4800);
    expect(parseDuration("12:75")).toBeNull();
    expect(parseDuration("abc")).toBeNull();
    expect(formatDuration(5025)).toBe("1:23:45");
    expect(formatDuration(1425)).toBe("23:45");
  });
  it("converts paces between units and to treadmill speed", () => {
    const perKm = parsePace("9:30", "imperial")!;
    expect(Math.round(perKm)).toBe(354);
    expect(formatPace(perKm, "imperial")).toBe("9:30/mi");
    // 60 ÷ 9.5 min/mile = 6.3 mph
    expect(treadmillSpeed(perKm).mph).toBe(6.3);
    expect(treadmillSpeed(300).kmh).toBe(12);
    expect(paceFrom(10, 3000)).toBe(300);
    expect(paceFrom(null, 3000)).toBeNull();
  });
});

describe("performance model", () => {
  it("is self-consistent and produces ordered zones", () => {
    const idx = performanceIndex(5, 25 * 60);
    expect(Math.round(equivalentTime(idx, 5))).toBe(1500);
    const z = pacesFromIndex(idx);
    expect(z.easy!.min).toBeGreaterThan(z.marathon!.min);
    expect(z.marathon!.min).toBeGreaterThan(z.threshold!.min);
    expect(z.threshold!.min).toBeGreaterThan(z.interval!.min);
    for (const r of Object.values(z)) expect(r!.min).toBeLessThanOrEqual(r!.max);
  });
  it("matches well-known race equivalencies roughly (25:00 5K → ~52 min 10K, ~1:55 half)", () => {
    const idx = performanceIndex(5, 25 * 60);
    expect(equivalentTime(idx, 10) / 60).toBeGreaterThan(50.5);
    expect(equivalentTime(idx, 10) / 60).toBeLessThan(53.5);
    expect(equivalentTime(idx, 21.0975) / 60).toBeGreaterThan(112);
    expect(equivalentTime(idx, 21.0975) / 60).toBeLessThan(118);
  });
  it("prediction is a range, penalised for low volume, and declines unsupported marathons", () => {
    const idx = performanceIndex(10, 50 * 60);
    const good = predictRace(idx, 21.0975, { weeklyKm: 40, longestKm: 18, confidence: "high", benchmarkKm: 10 });
    const low = predictRace(idx, 21.0975, { weeklyKm: 15, longestKm: 10, confidence: "high", benchmarkKm: 10 });
    expect("time" in good && "time" in low).toBe(true);
    if ("time" in good && "time" in low) {
      expect(good.low).toBeLessThan(good.time);
      expect(good.high).toBeGreaterThan(good.time);
      expect(low.time).toBeGreaterThan(good.time);
    }
    const m = predictRace(idx, 42.195, { weeklyKm: 12, longestKm: 8, confidence: "high", benchmarkKm: 10 });
    expect("unsupported" in m).toBe(true);
    expect("unsupported" in predictRace(idx, 100, { weeklyKm: 90, longestKm: 40, confidence: "high" })).toBe(true);
  });
  it("target options are ordered and realistic", () => {
    const idx = performanceIndex(10, 50 * 60);
    const p = predictRace(idx, 21.0975, { weeklyKm: 40, longestKm: 18, confidence: "high", benchmarkKm: 10 });
    if (!("time" in p)) throw new Error("expected prediction");
    const o = targetOptions(p, "recreational", 12);
    expect(o.ambitious).toBeLessThan(o.recommended);
    expect(o.recommended).toBeLessThan(o.conservative);
    expect(o.ambitious / p.time).toBeGreaterThan(0.95);
  });
  it("fitness ignores easy runs, discounts old results, falls back to easy pace with low confidence", () => {
    expect(estimateFitness([{ distance_km: 5, duration_s: 1500, performed_on: "2026-11-01", effort: "race" }], "2026-11-28").confidence).toBe("high");
    const old = estimateFitness([{ distance_km: 5, duration_s: 1500, performed_on: "2025-11-01", effort: "race" }], "2026-11-28");
    expect(old.index!).toBeLessThan(performanceIndex(5, 1500));
    expect(estimateFitness([], "2026-11-28", { easyPace: 400 }).confidence).toBe("low");
    expect(estimateFitness([], "2026-11-28").index).toBeNull();
  });
});

describe("heart rate", () => {
  it("builds labelled zones and never mixes methods", () => {
    expect(estimateMaxHr(40)).toBe(180);
    const z = hrZones({ method: "hrr", resting: 50, max: 190, maxMeasured: true })!;
    expect(z.method).toBe("hrr");
    expect(z.estimated).toBe(false);
    expect(z.zones[1].low).toBe(Math.round(50 + 0.6 * 140));
    const est = hrZones({}, 40)!;
    expect(est.estimated).toBe(true);
    expect(hrZones({ method: "lthr" })).toBeNull();
    expect(hrRangeFor("easy", est)?.label).toBe("Zone 2");
  });
});

describe("workout totals", () => {
  const zones = pacesFromIndex(45);
  it("counts repeats and separates estimated distance from time-only steps", () => {
    const b = W.intervals(10, "intermediate", 5);
    const t = computeTotals(b.structure, zones);
    expect(t.distanceKm).toBeGreaterThan(6);
    expect(t.estimatedKm).toBeGreaterThan(0); // timed jog recoveries
    const known = computeTotals(W.easy(8).structure, zones);
    expect(known).toMatchObject({ distanceKm: 8, estimatedKm: 0 });
  });
  it("6 × 800 m structure is nested and totals consistently", () => {
    const st = [
      { kind: "warmup" as const, zone: "easy" as const, distance_m: 1609 },
      { kind: "repeat" as const, times: 6, steps: [{ kind: "work" as const, zone: "interval" as const, distance_m: 800 }, { kind: "recovery" as const, zone: "recovery" as const, duration_s: 120 }] },
      { kind: "cooldown" as const, zone: "easy" as const, distance_m: 1609 },
    ];
    const t = computeTotals(st, zones);
    expect(t.distanceKm - t.estimatedKm).toBeCloseTo(3.218 + 4.8, 2);
  });
});

// ------------------------------------------------------------------------------------- adaptation
const TODAY = "2026-12-09"; // Wednesday
const targets = { zones: pacesFromIndex(42), basis: "performance" as const, effortLed: false };
let n = 0;
const wk = (date: string, type: string, km: number, o: Partial<PlanWorkout> = {}): PlanWorkout => {
  const b = type === "intervals" ? W.intervals(km, "intermediate", 10) : type === "long" ? W.longRun(km) : type === "tempo" ? W.tempo(km, "intermediate") : W.easy(km);
  const t = computeTotals(b.structure, targets.zones);
  return { id: `w${++n}`, scheduled_date: date, kind: "run", type: b.type, title: b.title, planned_distance_km: t.distanceKm, distance_estimated_km: t.estimatedKm, planned_duration_min: t.durationMin, difficulty: b.difficulty, is_key: ["intervals", "long", "tempo"].includes(b.type), structure: b.structure, targets, status: "scheduled", suspended: false, revision: 1, ...o };
};
const week = () => [wk("2026-12-07", "easy", 6), wk("2026-12-08", "intervals", 9), wk("2026-12-10", "easy", 6), wk("2026-12-11", "tempo", 9), wk("2026-12-13", "long", 16), wk("2026-12-15", "intervals", 9), wk("2026-12-17", "easy", 6), wk("2026-12-20", "long", 17)];
const ctx = (o: Partial<EvalContext> = {}): EvalContext => ({ today: TODAY, ability: "intermediate", workouts: week(), results: [], raceDate: null, paused: false, fitnessIndex: 42, paceBias: "recommended", ...o });

describe("adaptive engine", () => {
  it("completed workouts with normal feedback produce no change", () => {
    const ws = week();
    ws[0].status = "completed";
    ws[1].status = "completed";
    const res = [{ id: "r1", workout_id: ws[1].id, local_date: "2026-12-08", activity_type: "running", completion: "as_planned", distance_km: 9, moving_s: 2800, workout_type: "intervals", feedback: { rpe: 8, difficulty: 0, fatigue: "normal", pain: "none" } }];
    expect(evaluate(ctx({ workouts: ws, results: res }))).toEqual([]);
  });
  it("missed interval session moves within the week without cramming, or is skipped", () => {
    const ws = week();
    ws[0].status = "completed";
    const props = evaluate(ctx({ workouts: ws }));
    const m = props.find((p) => p.rule === "missed")!;
    expect(m).toBeDefined();
    expect(m.classification).toBe("minor");
    const moved = m.changes.find((c) => c.id === ws[1].id)!;
    if (moved.fields.scheduled_date) {
      // never onto a day adjacent to another hard session
      expect(moved.fields.scheduled_date).not.toBe("2026-12-12");
      expect(moved.fields.scheduled_date).not.toBe("2026-12-10");
    } else expect(moved.fields.status).toBe("missed");
    // total planned distance for the week never increases
    const total = (list: PlanWorkout[]) => list.filter((w) => w.status === "scheduled").reduce((s, w) => s + (w.planned_distance_km ?? 0), 0);
    const after = ws.map((w) => ({ ...w, ...(m.changes.find((c) => c.id === w.id)?.fields ?? {}) })) as PlanWorkout[];
    expect(total(after.filter((w) => w.scheduled_date >= TODAY))).toBeLessThanOrEqual(total(ws.filter((w) => w.scheduled_date >= TODAY)) + (ws[1].planned_distance_km ?? 0) + 0.01);
  });
  it("a missed key session with no safe slot is skipped", () => {
    const ws = [wk("2026-12-08", "intervals", 9), wk("2026-12-10", "tempo", 9), wk("2026-12-12", "intervals", 9), wk("2026-12-13", "long", 16)];
    const slot = findMoveSlot(ctx({ workouts: ws }), ws[0]);
    expect(slot).toBeNull();
  });
  it("very fatigued feedback eases the next hard session (minor)", () => {
    const ws = week();
    ws[0].status = "completed";
    ws[1].status = "completed";
    const res = [{ id: "r1", workout_id: ws[1].id, local_date: "2026-12-08", activity_type: "running", completion: "as_planned", distance_km: 9, moving_s: 2800, workout_type: "intervals", feedback: { rpe: 9, difficulty: 2, fatigue: "very", pain: "none" } }];
    const p = evaluate(ctx({ workouts: ws, results: res })).find((x) => x.rule === "single_fatigue")!;
    expect(p.classification).toBe("minor");
    expect(p.changes[0].id).toBe(ws[3].id); // Friday tempo
    expect(p.changes[0].fields.type).toBe("easy");
  });
  it("repeated hard feedback proposes a lighter week (major, needs approval)", () => {
    const ws = week().map((w) => (w.scheduled_date < TODAY ? { ...w, status: "completed" } : w));
    const res = ["2026-12-01", "2026-12-03", "2026-12-05", "2026-12-07", "2026-12-08"].map((d, k) => ({ id: `r${k}`, workout_id: null, local_date: d, activity_type: "running", completion: "as_planned", distance_km: 8, moving_s: 2700, workout_type: "easy", feedback: { rpe: 6, difficulty: 1, fatigue: "unusual", pain: "none" } }));
    const p = evaluate(ctx({ workouts: ws, results: res })).find((x) => x.rule === "repeated_fatigue")!;
    expect(p.classification).toBe("major");
    const before = p.changes.reduce((s, c) => s + (c.before.planned_distance_km ?? 0), 0);
    const after = p.changes.reduce((s, c) => s + (c.fields.planned_distance_km ?? 0), 0);
    expect(after).toBeLessThan(before);
  });
  it("pain that stopped a run suspends demanding sessions immediately (safety)", () => {
    const ws = week().map((w) => (w.scheduled_date < TODAY ? { ...w, status: "completed" } : w));
    const res = [{ id: "r1", workout_id: null, local_date: "2026-12-08", activity_type: "running", completion: "partial", distance_km: 3, moving_s: 1000, workout_type: "intervals", feedback: { rpe: 7, difficulty: 2, fatigue: "normal", pain: "stopped" } }];
    const p = evaluate(ctx({ workouts: ws, results: res })).find((x) => x.classification === "safety")!;
    expect(p.changes.every((c) => c.fields.suspended === true)).toBe(true);
    expect(p.changes.length).toBeGreaterThanOrEqual(2);
  });
  it("one fast run doesn't change paces, a consistent trend proposes it (major)", () => {
    const ws = week();
    const one = [{ id: "r1", workout_id: null, local_date: "2026-12-08", activity_type: "running", completion: "as_planned", distance_km: 9, moving_s: 2400, workout_type: "intervals", feedback: { rpe: 6, difficulty: -2, fatigue: "fresh", pain: "none" } }];
    expect(evaluate(ctx({ workouts: ws, results: one })).some((p) => p.rule === "easier_trend")).toBe(false);
    const many = ["2026-11-24", "2026-11-27", "2026-12-01", "2026-12-04", "2026-12-08"].map((d, k) => ({ ...one[0], id: `e${k}`, local_date: d }));
    const p = evaluate(ctx({ workouts: ws, results: many })).find((x) => x.rule === "easier_trend")!;
    expect(p.classification).toBe("major");
    expect(p.meta?.fitnessIndex).toBeGreaterThan(42);
  });
  it("unplanned demanding activity nudges the next hard session (minor)", () => {
    const ws = week().map((w) => (w.scheduled_date < TODAY ? { ...w, status: "completed" } : w));
    const res = [{ id: "u1", workout_id: null, local_date: "2026-12-10", activity_type: "running", completion: "unplanned", distance_km: 14, moving_s: 5000, feedback: { rpe: 8, difficulty: 0, fatigue: "normal", pain: "none" } }];
    const p = evaluate(ctx({ today: "2026-12-10", workouts: ws, results: res })).find((x) => x.rule === "unplanned_load");
    expect(p?.classification).toBe("minor");
  });
  it("vacation with no running cancels sessions and eases the return", () => {
    const ch = vacationChanges(week(), "2026-12-07", "2026-12-13", "none");
    expect(ch.filter((c) => c.fields.status === "cancelled").length).toBe(5);
    expect(ch.some((c) => c.fields.type === "easy")).toBe(true); // first quality after return becomes easy
  });
  it("not feeling 100%: short easy only, then graded return", () => {
    const ws = week();
    const ch = notFeelingChanges(ws, "2026-12-07", 4, "short_easy", "slow");
    const inRange = ch.filter((c) => ws.find((w) => w.id === c.id)!.scheduled_date <= "2026-12-10");
    expect(inRange.every((c) => c.fields.status === "cancelled" || (c.fields.planned_distance_km ?? 0) <= 5.1)).toBe(true);
    const after = ch.filter((c) => ws.find((w) => w.id === c.id)!.scheduled_date > "2026-12-10");
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((c) => (c.fields.planned_distance_km ?? 0) < (c.before.planned_distance_km ?? 99))).toBe(true);
  });
  it("pause suspends; resume restores with a graded return; undo reverses", () => {
    const ws = week();
    const p = pauseChanges(ws, "2026-12-07", "2026-12-13");
    expect(p.length).toBe(5);
    const paused = ws.map((w) => ({ ...w, ...(p.find((c) => c.id === w.id)?.fields ?? {}) }));
    const r = resumeChanges(paused as PlanWorkout[], "2026-12-14", 7);
    expect(r.some((c) => c.fields.suspended === false)).toBe(true);
    const undo = reverseChanges(p.map((c) => ({ ...c, revision_after: 2 })));
    expect(undo[0].fields.suspended).toBe(false);
    expect(undo[0].expected_revision).toBe(2);
  });
});

describe("matching, analytics, records", () => {
  it("matches same-day runs with similar distance, refuses other days or activities", () => {
    const w = { id: "w", scheduled_date: "2026-12-08", kind: "run", planned_distance_km: 11.3, planned_duration_min: 70 };
    expect(matchConfidence(w, { id: "a", activity: "running", local_date: "2026-12-08", distance_km: 11.2, duration_min: 92 })).toBe("high");
    expect(matchConfidence(w, { id: "a", activity: "running", local_date: "2026-12-10", distance_km: 11.3, duration_min: 70 })).toBe("none");
    expect(matchConfidence(w, { id: "a", activity: "cycling", local_date: "2026-12-08", distance_km: 11.3, duration_min: 70 })).toBe("none");
    expect(matchConfidence(w, { id: "a", activity: "running", local_date: "2026-12-09", distance_km: 11, duration_min: 70 })).toBe("uncertain");
    expect(pairActivities([w], [{ id: "a", activity: "running", local_date: "2026-12-08", distance_km: 11, duration_min: 70 }, { id: "b", activity: "running", local_date: "2026-12-08", distance_km: 3, duration_min: 20 }])[0].activity.id).toBe("a");
  });
  it("distance-weighted pace, session RPE load and load trend", () => {
    expect(weightedPace([{ distance_km: 10, moving_s: 3000 }, { distance_km: 2, moving_s: 900 }])).toBe(325);
    expect(sessionLoad({ moving_s: 3600, rpe: 5 })).toBe(300);
    expect(sessionLoad({ moving_s: 3600, rpe: null })).toBeNull();
    const l = trainingLoad([{ id: "1", local_date: "2026-12-08", activity_type: "running", completion: "as_planned", distance_km: 30, moving_s: 9000, rpe: 5 }], "2026-12-09");
    expect(l.acuteKm).toBe(30);
  });
  it("weekly series separates no data from zero and adherence ignores cancelled sessions", () => {
    const s = weeklySeries([], [], "2026-11-30", "2026-12-13");
    expect(s[0].data).toBe("none");
    const a = adherence([{ id: "1", scheduled_date: "2026-12-01", kind: "run", type: "easy", status: "completed", planned_distance_km: 5 }, { id: "2", scheduled_date: "2026-12-02", kind: "run", type: "easy", status: "cancelled", planned_distance_km: 5 }, { id: "3", scheduled_date: "2026-12-03", kind: "run", type: "easy", status: "missed", planned_distance_km: 5 }], new Map([["1", { distance_km: 9 }]]), "2026-12-09");
    expect(a.scheduled).toBe(2);
    expect(a.rate).toBe(0.5);
    expect(a.completedKm).toBe(5.5); // extra distance not rewarded
  });
  it("records: full-distance efforts and split-based bests only — never inferred from average pace", () => {
    expect(recordEfforts({ distance_km: 5.05, moving_s: 1500, elapsed_s: 1510 })).toEqual([{ key: "5k", seconds: 1510, method: "full" }]);
    expect(recordEfforts({ distance_km: 8.05, moving_s: 2400 })).toEqual([]); // 5 miles ≠ 5K
    const splits = [300, 290, 285, 295, 288, 310, 305, 300].map((s, i) => ({ kind: "split", distance_m: 1000, duration_s: s, position: i }));
    const r = recordEfforts({ distance_km: 8, moving_s: 2373 }, splits);
    expect(r.find((x) => x.key === "5k")?.seconds).toBe(1458);
    expect(recordEfforts({ distance_km: 5, moving_s: 1500, treadmill: true })).toEqual([]);
  });
  it("interval analysis reports completion and consistency", () => {
    const a = intervalAnalysis([{ distance_m: 800, duration_s: 200, completed: true }, { distance_m: 800, duration_s: 202, completed: true }, { distance_m: 800, duration_s: 199, completed: true }], { min: 245, max: 255 }, 6)!;
    expect(a.completion).toBe(50);
    expect(a.consistency).toBe("very consistent");
  });
  it("aerobic trend needs enough comparable runs", () => {
    expect(aerobicTrend(easyPaceTrend([]))).toBeNull();
  });
});

describe("race prep & exports", () => {
  it("pacing plan totals exactly the target for every strategy", () => {
    for (const s of ["even", "conservative", "negative", "effort"] as const) {
      const p = pacingPlan(21.0975, 6900, s, "mi");
      expect(p.at(-1)!.cumulativeS).toBe(6900);
      expect(Math.abs(p.reduce((a, x) => a + x.splitS, 0) - 6900)).toBeLessThanOrEqual(p.length);
    }
    const neg = pacingPlan(10, 3000, "negative", "km");
    expect(neg[0].pace).toBeGreaterThan(neg.at(-1)!.pace);
  });
  it("fueling guidance scales with duration and never recommends overdrinking", () => {
    expect(fuelingGuidance(45, 70).carbsPerHour).toBeNull();
    expect(fuelingGuidance(120, 70).carbsPerHour).toEqual([30, 60]);
    expect(fuelingGuidance(240, 70).carbsPerHour).toEqual([60, 90]);
    expect(fuelingGuidance(240, 70).hydration.join(" ")).toMatch(/overdrink/i);
    expect(recoveryDays(42.195)).toBe(14);
  });
  it("CSV escapes formulas; ICS is all-day and folded", () => {
    const w = { id: "11111111-1111-1111-1111-111111111111", scheduled_date: "2026-12-08", kind: "run", type: "easy", title: "=HYPERLINK(1)", phase: "base", status: "scheduled", planned_distance_km: 8, planned_duration_min: 48, purpose: "x", structure: W.easy(8).structure, targets, plan_version: 1 };
    const csv = workoutsCsv([w], [], "imperial");
    expect(csv).toContain("'=HYPERLINK(1)");
    const ics = plansIcs([w], "metric", { calName: "Fuel Run", appUrl: "https://x.test" });
    expect(ics).toContain("DTSTART;VALUE=DATE:20261208");
    expect(ics).toContain("DTEND;VALUE=DATE:20261209");
    expect(ics.split("\r\n").every((l) => l.length <= 75)).toBe(true);
  });
});

import { computeAdjustment, DEFAULT_ACTIVITY_SETTINGS } from "@/lib/activity/adjust";
import { findDuplicatePairs } from "@/lib/activity/reconcile";

describe("Fuel nutrition integration (no double counting)", () => {
  const D = "2026-12-08";
  const planned = { id: "p", activity: "running", status: "planned" as const, source: "manual" as const, local_date: D, logged_at: `${D}T13:00:00Z`, duration_min: 70, distance_km: 11.3, calories: 600 };
  const garmin = { id: "g", activity: "running", status: "completed" as const, source: "garmin" as const, local_date: D, logged_at: `${D}T16:00:00Z`, duration_min: 72, distance_km: 11.4, calories: 1001 };
  const settings = { ...DEFAULT_ACTIVITY_SETTINGS, mode: "manual" as const, eat_back_pct: 100 };
  const targets = { calories: 2000, protein_g: 150, carbs_g: 200, fat_g: 70 };
  it("a planned Fuel Run session counts provisionally until the watch syncs", () => {
    const a = computeAdjustment({ targets, settings, date: D, imported: null, workouts: [planned], bodyKg: 70 });
    expect(a.provisional).toBe(true);
    expect(a.planned).toBe(600);
  });
  it("the synced Garmin run replaces the planned estimate — counted once", () => {
    const pair = findDuplicatePairs([planned, garmin], [], "manual");
    expect(pair[0]?.confidence).toBe("high");
    const linked = { ...planned, status: "completed" as const, matched_entry_id: "g" };
    const a = computeAdjustment({ targets, settings, date: D, imported: null, workouts: [linked, garmin], bodyKg: 70 });
    expect(a.provisional).toBe(false);
    expect(a.detail.workouts).toHaveLength(1);
    expect(a.detail.workouts[0].id).toBe("g");
  });
  it("a cancelled/skipped session removes its provisional contribution", () => {
    const a = computeAdjustment({ targets, settings, date: D, imported: null, workouts: [{ ...planned, status: "cancelled" }], bodyKg: 70 });
    expect(a.total).toBe(0);
  });
});
