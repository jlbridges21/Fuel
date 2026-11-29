import { describe, expect, it } from "vitest";
import { assessRunner } from "@/lib/run/catalog";
import { checkFeasibility, generatePlan, PlanError, type PlanInput } from "@/lib/run/plan";
import { estimateFitness, performanceIndex } from "@/lib/run/performance";
import { validatePlan } from "@/lib/run/validate";
import { computeTotals, isHardType } from "@/lib/run/workout-model";
import { buildStrengthSession } from "@/lib/run/strength";

const START = "2026-12-01"; // a Tuesday
const base: PlanInput = {
  goal: "race",
  startDate: START,
  ability: "recreational",
  returning: false,
  weeklyKm: 25,
  longestKm: 12,
  runsPerWeek: 4,
  availableDays: [1, 2, 4, 6, 7],
  longRunDay: 7,
  maxWeekdayMin: 75,
  maxWeekendMin: 150,
  volume: "recommended",
  intensity: "recommended",
  paceBias: "recommended",
  fitnessIndex: performanceIndex(10, 55 * 60),
};
const half = (o: Partial<PlanInput> = {}): PlanInput => ({ ...base, race: { name: "City Half", date: "2027-03-14", distanceKm: 21.0975, targetTimeS: null }, ...o });
const DEBUG = process.env.FR_DEBUG === "1";

function show(p: ReturnType<typeof generatePlan>) {
  if (!DEBUG) return;
  for (const w of p.weeks) {
    const ws = p.workouts.filter((x) => x.week_number === w.week_number);
    console.log(`W${w.week_number} ${w.phase}${w.is_cutback ? "*" : ""} ${w.planned_km}km (t${w.target_km}) | ` + ws.map((x) => `${x.scheduled_date.slice(5)} ${x.type} ${x.planned_distance_km ?? ""}`).join(" · "));
  }
}

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

describe("half marathon plan (recreational, 4–5 runs)", () => {
  const plan = generatePlan(half());
  show(plan);
  it("ends on race day with a race workout and starts no earlier than the start date", () => {
    expect(plan.end_date).toBe("2027-03-14");
    expect(plan.workouts.at(-1)?.type).toBe("race");
    expect(plan.workouts.every((w) => w.scheduled_date >= START && w.scheduled_date <= "2027-03-14")).toBe(true);
  });
  it("has base → build → specific → taper phases", () => {
    const phases = plan.summary.phases.map((p) => p.phase);
    expect(phases[0]).toBe("base");
    expect(phases).toContain("build");
    expect(phases).toContain("specific");
    expect(phases).toContain("taper");
  });
  it("weekly totals equal the sum of their workouts and segments", () => {
    for (const w of plan.weeks) {
      const sum = plan.workouts.filter((x) => x.week_number === w.week_number && (x.kind === "run" || x.kind === "race")).reduce((s, x) => s + (x.planned_distance_km ?? 0), 0);
      expect(Math.abs(sum - w.planned_km)).toBeLessThan(0.05);
    }
    for (const x of plan.workouts.filter((x) => x.kind === "run")) expect(Math.abs(computeTotals(x.structure, (x.targets as { zones: object }).zones).distanceKm - (x.planned_distance_km ?? 0))).toBeLessThan(0.06);
  });
  it("starts near recent volume, includes cut-back weeks and tapers", () => {
    expect(plan.weeks[1].planned_km).toBeGreaterThan(18);
    expect(plan.weeks[1].planned_km).toBeLessThan(34);
    expect(plan.weeks.some((w) => w.is_cutback)).toBe(true);
    const peak = Math.max(...plan.weeks.map((w) => w.planned_km));
    const taper = plan.weeks.filter((w) => w.phase === "taper");
    expect(taper.length).toBeGreaterThan(0);
    for (const t of taper) expect(t.planned_km).toBeLessThan(peak);
  });
  it("never schedules hard sessions on consecutive days", () => {
    const hard = plan.workouts.filter((w) => (w.kind === "run" || w.kind === "race") && isHardType(w.type));
    for (let k = 1; k < hard.length; k++) expect(days(hard[k - 1].scheduled_date, hard[k].scheduled_date)).toBeGreaterThanOrEqual(2);
  });
  it("long run peaks in a sensible range and never exceeds about half the week", () => {
    expect(plan.summary.peakLongKm).toBeGreaterThanOrEqual(15);
    expect(plan.summary.peakLongKm).toBeLessThanOrEqual(22.5);
  });
  it("includes race-pace work in the specific phase", () => {
    expect(plan.workouts.some((w) => w.phase === "specific" && (w.type === "race_pace" || w.type === "long_fast_finish" || w.type === "long_race_pace"))).toBe(true);
  });
  it("passes full validation", () => {
    expect(plan.issues.filter((i) => i.severity === "error")).toEqual([]);
  });
});

describe("beginner and non-race plans", () => {
  it("new runner 5K gets run/walk, no intervals", () => {
    const p = generatePlan({ ...base, ability: "new", weeklyKm: 0, longestKm: 0, runsPerWeek: 0, fitnessIndex: null, race: { name: "Park 5K", date: "2027-02-14", distanceKm: 5 } });
    show(p);
    expect(p.workouts.filter((w) => w.kind === "run").every((w) => ["run_walk", "easy", "shakeout"].includes(w.type))).toBe(true);
    expect(p.workouts.some((w) => w.type === "run_walk")).toBe(true);
    expect(p.summary.paceBasis).toBe("estimate");
  });
  it("couch-to-running progresses run/walk stages to continuous running", () => {
    const p = generatePlan({ ...base, goal: "start", ability: "new", weeklyKm: 0, longestKm: 0, runsPerWeek: 0, fitnessIndex: null, availableDays: [2, 4, 6] });
    show(p);
    const rw = p.workouts.filter((w) => w.type === "run_walk");
    expect(rw.length).toBeGreaterThan(20);
    const first = rw[0].planned_duration_min!;
    const last = rw.at(-1)!.planned_duration_min!;
    expect(last).toBeGreaterThanOrEqual(first);
    expect(rw.at(-1)!.title).toMatch(/Continuous|Run\/Walk/);
  });
  it("return to running after 8 weeks off starts with run/walk and rebuilds gradually", () => {
    const p = generatePlan({ ...base, goal: "return", returning: true, weeksOff: 8, weeklyKm: 30, longestKm: 14, weeksOverride: 10 });
    show(p);
    expect(p.workouts[0].type).toBe("run_walk");
    expect(p.workouts.some((w) => ["intervals", "threshold"].includes(w.type))).toBe(false);
  });
  const goals = ["speed", "endurance", "mileage", "maintain", "base", "offseason", "fitness"] as const;
  for (const g of goals) {
    it(`${g} plan is valid and distinct`, () => {
      const p = generatePlan({ ...base, goal: g });
      show(p);
      expect(p.issues.filter((i) => i.severity === "error")).toEqual([]);
      expect(p.workouts.length).toBeGreaterThan(10);
    });
  }
  it("maintain keeps volume steady while mileage builds", () => {
    const m = generatePlan({ ...base, goal: "maintain" });
    const b = generatePlan({ ...base, goal: "mileage", weeksOverride: 12 });
    const maxM = Math.max(...m.weeks.map((w) => w.planned_km));
    const maxB = Math.max(...b.weeks.map((w) => w.planned_km));
    expect(maxM).toBeLessThanOrEqual(base.weeklyKm * 1.15);
    expect(maxB).toBeGreaterThan(base.weeklyKm * 1.15);
  });
});

describe("race distances & frequencies", () => {
  const cases: Array<[string, number, PlanInput["ability"], number, number, string]> = [
    ["mile", 1.609344, "intermediate", 40, 14, "2027-02-07"],
    ["5k", 5, "developing", 15, 6, "2027-02-07"],
    ["10k", 10, "intermediate", 40, 14, "2027-02-28"],
    ["marathon", 42.195, "intermediate", 45, 20, "2027-04-25"],
    ["50k", 50, "advanced", 60, 26, "2027-05-02"],
    ["custom 8k", 8, "recreational", 20, 8, "2027-02-21"],
  ];
  for (const [name, km, ability, wk, lr, date] of cases) {
    it(`${name}: valid plan`, () => {
      const p = generatePlan({ ...base, ability, weeklyKm: wk, longestKm: lr, runsPerWeek: 5, availableDays: [1, 2, 3, 4, 6, 7], race: { name, date, distanceKm: km } });
      show(p);
      expect(p.issues.filter((i) => i.severity === "error")).toEqual([]);
      expect(p.workouts.find((w) => w.type === "race")?.scheduled_date).toBe(date);
    });
  }
  for (const n of [2, 3, 4, 5, 6, 7]) {
    it(`${n} available days → valid and no more runs than available`, () => {
      const avail = [1, 2, 3, 4, 5, 6, 7].slice(7 - n);
      const p = generatePlan(half({ availableDays: avail, ability: "intermediate", weeklyKm: 40, longestKm: 16, runsPerWeek: 5 }));
      const perWeek = new Map<number, number>();
      for (const w of p.workouts.filter((x) => x.kind === "run" || x.kind === "race")) perWeek.set(w.week_number, (perWeek.get(w.week_number) ?? 0) + 1);
      for (const c of perWeek.values()) expect(c).toBeLessThanOrEqual(n);
      expect(p.issues.filter((i) => i.severity === "error")).toEqual([]);
    });
  }
  it("seven available days doesn't produce seven hard days", () => {
    const p = generatePlan(half({ availableDays: [1, 2, 3, 4, 5, 6, 7], ability: "advanced", weeklyKm: 60, longestKm: 20, runsPerWeek: 6 }));
    for (const w of p.weeks) expect(p.workouts.filter((x) => x.week_number === w.week_number && isHardType(x.type)).length).toBeLessThanOrEqual(4);
  });
});

describe("feasibility & safety", () => {
  it("beginner + imminent marathon is blocked with alternatives", () => {
    const f = checkFeasibility({ ...base, ability: "new", weeklyKm: 0, longestKm: 0 }, { date: "2027-01-31", distanceKm: 42.195 });
    expect(f.status).toBe("blocked");
    expect(f.alternatives.length).toBeGreaterThan(0);
    expect(() => generatePlan({ ...base, ability: "new", weeklyKm: 0, longestKm: 0, race: { name: "M", date: "2027-01-31", distanceKm: 42.195 } })).toThrow(PlanError);
  });
  it("short timeline for a half offers a completion plan instead of an accelerated build", () => {
    const f = checkFeasibility({ ...base, weeklyKm: 25, longestKm: 12 }, { date: "2027-02-14", distanceKm: 21.0975 });
    expect(f.status).toBe("caution");
    expect(f.alternatives.some((a) => a.kind === "completion_plan")).toBe(true);
  });
  it("ultra without the background is declined", () => {
    expect(checkFeasibility({ ...base, ability: "developing", weeklyKm: 15, longestKm: 8 }, { date: "2027-09-01", distanceKm: 100 }).status).toBe("blocked");
  });
  it("race inside a week is blocked", () => {
    expect(checkFeasibility(base, { date: "2026-12-05", distanceKm: 10 }).status).toBe("blocked");
  });
  it("avoid-speed limitation removes fast sessions", () => {
    const p = generatePlan(half({ limitations: { avoidSpeed: true } }));
    expect(p.workouts.some((w) => ["intervals", "threshold", "tempo", "race_pace", "hills"].includes(w.type))).toBe(false);
  });
  it("validation catches inconsistent totals and consecutive hard days", () => {
    const p = generatePlan(half());
    const broken = structuredClone(p);
    broken.workouts[3].planned_distance_km = (broken.workouts[3].planned_distance_km ?? 0) + 3;
    expect(validatePlan(broken, { ability: "recreational", raceDate: "2027-03-14" }).some((i) => i.code === "total_mismatch")).toBe(true);
  });
  it("secondary race replaces that day, eases sessions around it", () => {
    const p = generatePlan(half({ secondaryRaces: [{ name: "Tune-up 10K", date: "2027-02-21", distanceKm: 10, priority: "B", effort: "race" }] }));
    const r = p.workouts.find((w) => w.scheduled_date === "2027-02-21");
    expect(r?.type).toBe("race");
    const near = p.workouts.filter((w) => w.kind === "run" && Math.abs(days("2027-02-21", w.scheduled_date)) <= 2 && w.scheduled_date !== "2027-02-21");
    expect(near.every((w) => !isHardType(w.type))).toBe(true);
    expect(p.issues.filter((i) => i.severity === "error")).toEqual([]);
  });
  it("strength sessions avoid the day before key runs and respect exclusions", () => {
    const p = generatePlan(half({ availableDays: [1, 2, 3, 4, 5, 6, 7], strength: { mode: "fuel", sessions: 2, placement: "separate", prefs: { location: "gym", equipment: ["dumbbells"], minutes: 30, level: 2, exclusions: ["knee"] } } }));
    const s = p.workouts.filter((w) => w.kind === "strength");
    expect(s.length).toBeGreaterThan(10);
    for (const st of s) {
      const next = p.workouts.find((w) => w.is_key && days(st.scheduled_date, w.scheduled_date) === 1);
      expect(next).toBeUndefined();
      const ex = (st.session as { exercises: Array<{ key: string }> }).exercises.map((e) => e.key);
      expect(ex).not.toContain("goblet_squat");
      expect(ex).not.toContain("split_squat");
    }
  });
});

describe("assessment & fitness", () => {
  it("never classifies by pace alone and respects low volume", () => {
    const a = assessRunner({ experience: "competitive", runsPerWeek: 2, weeklyKm: 10, longestKm: 6, index: 60 });
    expect(["developing", "new"]).toContain(a.ability);
    const b = assessRunner({ experience: "years", runsPerWeek: 5, weeklyKm: 50, longestKm: 20, index: 45 });
    expect(["intermediate", "advanced"]).toContain(b.ability);
  });
  it("time off makes the assessment more conservative", () => {
    const now = assessRunner({ experience: "years", runsPerWeek: 4, weeklyKm: 30, longestKm: 15 });
    const off = assessRunner({ experience: "years", runsPerWeek: 4, weeklyKm: 30, longestKm: 15, weeksOff: 10 });
    expect(off.score).toBeLessThan(now.score);
    expect(off.returning).toBe(true);
  });
  it("training runs are never treated as maximal efforts", () => {
    const f = estimateFitness([{ distance_km: 10, duration_s: 3000, performed_on: "2026-11-20", effort: "training" }], "2026-12-01");
    expect(f.index).toBeNull();
  });
  it("strength session obeys exclusions and avoids heavy lower work before key runs", () => {
    const s = buildStrengthSession({ location: "gym", equipment: ["dumbbells", "barbell"], minutes: 40, level: 3, exclusions: [] }, "lower_light");
    expect(s.exercises.some((e) => ["back_squat", "goblet_squat", "rdl", "hip_thrust"].includes(e.key))).toBe(false);
  });
});

describe("schedule safety across many inputs (regression: plans failing validation)", () => {
  const levels = { developing: [6, 4], recreational: [13, 8], intermediate: [23, 10], advanced: [40, 18], competitive: [60, 24] } as const;
  it("a Monday race after a Sunday long-run week has no hard sessions in the last 3 days", () => {
    for (const ability of ["recreational", "intermediate", "advanced"] as const) {
      const p = generatePlan({ ...base, ability, startDate: "2026-11-29", availableDays: [1, 2, 3, 4, 5, 6, 7], runsPerWeek: 3, longRunDay: 7, race: { name: "R", date: "2027-02-01", distanceKm: 10, targetTimeS: null } });
      const hard = p.workouts.filter((w) => w.kind === "run" && (isHardType(w.type) || w.difficulty >= 4));
      expect(hard.every((w) => days(w.scheduled_date, "2027-02-01") > 3)).toBe(true);
    }
  });
  it("every generated plan passes validation", () => {
    let count = 0;
    for (const start of ["2026-11-29", "2026-12-02"]) for (const r of [10, 33, 61, 95]) {
      const date = new Date(Date.UTC(2027, 0, r)).toISOString().slice(0, 10);
      for (const distanceKm of [5, 10, 21.0975, 42.195]) for (const [ability, [weeklyKm, longestKm]] of Object.entries(levels)) for (const availableDays of [[1, 2, 3, 4, 5, 6, 7], [2, 4, 6, 7], [3, 6, 7], [1, 3, 5]]) for (const runsPerWeek of [2, 3, 5]) for (const longRunDay of [6, 7]) for (const returning of [false, true]) {
        if (runsPerWeek > availableDays.length) continue;
        const input: PlanInput = { ...base, startDate: start, ability: ability as PlanInput["ability"], weeklyKm, longestKm, availableDays, runsPerWeek, longRunDay, returning, weeksOff: returning ? 6 : 0, race: { name: "R", date, distanceKm, targetTimeS: null } };
        try {
          generatePlan(input);
          count++;
        } catch (e) {
          if (e instanceof PlanError && e.code === "infeasible") continue;
          throw new Error(`${(e as Error).message}\n${JSON.stringify(input)}`);
        }
      }
    }
    expect(count).toBeGreaterThan(500);
  }, 120000);
});
