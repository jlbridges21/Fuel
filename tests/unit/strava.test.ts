import { describe, expect, it } from "vitest";
import { computeAdjustment, countedWorkouts, DEFAULT_ACTIVITY_SETTINGS, missingFromPrimary, sameImportedSession, stravaExpiredOnOrBefore, workoutNetKcal, type ActivitySettings, type WorkoutForAdjust } from "@/lib/activity/adjust";
import { scoreDay } from "@/lib/health-score";
import { dayAchievement } from "@/lib/nutrition/achievement";
import { findDuplicatePairs, type ReconcileWorkout } from "@/lib/activity/reconcile";
import { withoutStrava, type ActivityContext } from "@/lib/health/context";
import { isStravaEvent } from "@/lib/health/strava";
import { garminIdFromUpload, grantedActivityScope, parseStravaActivity, stravaActivity, stravaScopes, stravaSportLabel } from "@/lib/health/strava-map";

const DATE = "2026-11-28";
const targets = { calories: 2400, protein_g: 180, carbs_g: 260, fat_g: 70 };
const S = (o: Partial<ActivitySettings> = {}): ActivitySettings => ({ ...DEFAULT_ACTIVITY_SETTINGS, mode: "manual", eat_back_pct: 50, ...o });

// Shaped like Strava's documented SummaryActivity / DetailedActivity samples.
const summary = {
  id: 154504250376823,
  name: "Morning Run",
  type: "Run",
  sport_type: "Run",
  start_date: "2026-11-28T14:02:11Z",
  start_date_local: "2026-11-28T08:02:11Z",
  timezone: "(GMT-06:00) America/Chicago",
  moving_time: 2400,
  elapsed_time: 2580,
  distance: 8046.7,
  private: false,
  visibility: "everyone",
  external_id: "garmin_push_25228059286",
  map: { summary_polyline: "abc" },
};

describe("Strava activity parsing", () => {
  it("normalizes a summary activity using the athlete's local date and moving time", () => {
    const w = parseStravaActivity(summary)!;
    expect(w).toMatchObject({ external_id: "154504250376823", local_date: DATE, activity: "running", started_at: "2026-11-28T14:02:11.000Z", duration_min: 40, distance_km: 8.047, calories: null });
    expect(w.meta).toMatchObject({ provider: "strava", sportType: "Run", garminActivityId: "25228059286", private: false, detailed: false });
  });
  it("never keeps titles, maps or other free text", () => {
    const json = JSON.stringify(parseStravaActivity(summary));
    expect(json).not.toContain("Morning Run");
    expect(json).not.toContain("abc");
  });
  it("uses detailed calories, then ride kilojoules, else leaves calories for Point & Eat to estimate", () => {
    expect(parseStravaActivity({ ...summary, calories: 612.4, device_name: "Apple Watch" })).toMatchObject({ calories: 612.4, meta: { calorieOrigin: "calories", device: "Apple Watch", detailed: true } });
    expect(parseStravaActivity({ ...summary, sport_type: "Ride", calories: 0, kilojoules: 780.5 })).toMatchObject({ activity: "cycling", calories: 780.5, meta: { calorieOrigin: "kilojoules" } });
    expect(parseStravaActivity({ ...summary, calories: 0 })!.calories).toBeNull();
  });
  it("late-evening local workouts stay on their local day", () => {
    expect(parseStravaActivity({ ...summary, start_date: "2026-11-29T03:30:00Z", start_date_local: "2026-11-28T21:30:00Z" })!.local_date).toBe(DATE);
  });
  it("flags private activities and rejects malformed ones", () => {
    expect(parseStravaActivity({ ...summary, private: true })!.meta.private).toBe(true);
    expect(parseStravaActivity({ ...summary, visibility: "only_me" })!.meta.private).toBe(true);
    expect(parseStravaActivity({ ...summary, id: undefined })).toBeNull();
    expect(parseStravaActivity({ ...summary, start_date: "nope" })).toBeNull();
    expect(parseStravaActivity(null)).toBeNull();
  });
});

describe("Strava sport types", () => {
  it("maps every workout type, including unknown future ones", () => {
    const cases: Array<[string, string]> = [
      ["TrailRun", "running"], ["VirtualRun", "running"], ["Walk", "walking"], ["Hike", "hiking"], ["GravelRide", "cycling"], ["EBikeRide", "cycling"], ["VirtualRide", "cycling"],
      ["Swim", "swimming"], ["WeightTraining", "strength"], ["HighIntensityIntervalTraining", "hiit"], ["Crossfit", "hiit"], ["Elliptical", "elliptical"], ["StairStepper", "elliptical"],
      ["Rowing", "rowing"], ["Kayaking", "rowing"], ["Pickleball", "sports"], ["Tennis", "sports"], ["Yoga", "other"], ["Workout", "other"], ["SomethingNew2030", "other"],
    ];
    for (const [t, a] of cases) expect(stravaActivity(t), t).toBe(a);
    expect(stravaActivity(null, "Run")).toBe("running"); // legacy `type` fallback
  });
  it("labels types for display", () => {
    expect(stravaSportLabel("MountainBikeRide")).toBe("Mountain Bike Ride");
    expect(stravaSportLabel("HighIntensityIntervalTraining")).toBe("HIIT");
    expect(stravaSportLabel(null)).toBeNull();
  });
  it("reads Garmin ids from Garmin uploads only", () => {
    expect(garminIdFromUpload("garmin_ping_123456789")).toBe("123456789");
    expect(garminIdFromUpload("garmin_push_25228059286")).toBe("25228059286");
    expect(garminIdFromUpload("A1B2C3.fit")).toBeNull();
    expect(garminIdFromUpload(undefined)).toBeNull();
  });
});

describe("Strava OAuth scopes", () => {
  it("asks for private activities only when the athlete opts in", () => {
    expect(stravaScopes(false)).toBe("read,activity:read");
    expect(stravaScopes(true)).toBe("read,activity:read_all");
  });
  it("detects what the athlete actually granted", () => {
    expect(grantedActivityScope("read,activity:read_all")).toBe("all");
    expect(grantedActivityScope("read,activity:read")).toBe("public");
    expect(grantedActivityScope("read")).toBeNull(); // unchecked activity access on Strava's screen
    expect(grantedActivityScope(null)).toBeNull();
  });
});

describe("Strava webhook events", () => {
  it("accepts Strava's documented event shape", () => {
    expect(isStravaEvent({ aspect_type: "create", event_time: 1516126040, object_id: 1360128428, object_type: "activity", owner_id: 134815, subscription_id: 120475, updates: {} })).toBe(true);
    expect(isStravaEvent({ aspect_type: "update", event_time: 1516126040, object_id: 134815, object_type: "athlete", owner_id: 134815, updates: { authorized: "false" } })).toBe(true);
  });
  it("rejects anything else", () => {
    expect(isStravaEvent({ aspect_type: "create", object_type: "club", object_id: 1, owner_id: 1, event_time: 1 })).toBe(false);
    expect(isStravaEvent({ aspect_type: "drop", object_type: "activity", object_id: 1, owner_id: 1, event_time: 1 })).toBe(false);
    expect(isStravaEvent("hello")).toBe(false);
  });
});

// Same 40-minute run from Garmin, its Strava copy, and a manual log.
const garmin: WorkoutForAdjust = { id: "g", status: "completed", source: "garmin", external_id: "25228059286", activity: "running", calories: 600, calories_source: "imported", duration_min: 40, logged_at: "2026-11-28T14:02:00Z" };
const strava: WorkoutForAdjust = { id: "s", status: "completed", source: "strava", external_id: "154504250376823", source_meta: { garminActivityId: "25228059286" }, activity: "running", calories: 520, calories_source: "imported", duration_min: 40, logged_at: "2026-11-28T14:02:11Z" };
const manual: WorkoutForAdjust = { id: "m", status: "completed", source: "manual", activity: "running", calories: 450, calories_source: "estimate", duration_min: 40, logged_at: "2026-11-28T14:30:00Z" };

describe("one workout, many services", () => {
  it("recognizes Strava's copy of a Garmin activity", () => {
    expect(sameImportedSession(garmin, strava)).toBe(true);
    // Without the Garmin id, a close start and duration still match…
    expect(sameImportedSession(garmin, { ...strava, source_meta: null, logged_at: "2026-11-28T14:10:00Z" })).toBe(true);
    // …but a different activity or a separate session does not.
    expect(sameImportedSession(garmin, { ...strava, source_meta: null, activity: "cycling" })).toBe(false);
    expect(sameImportedSession(garmin, { ...strava, source_meta: null, logged_at: "2026-11-28T19:00:00Z" })).toBe(false);
  });
  it("manual primary: counts Garmin's copy once, not Strava's as well", () => {
    expect(countedWorkouts([garmin, strava], "manual").map((w) => w.id)).toEqual(["g"]);
  });
  it("Strava primary: only Strava counts", () => {
    expect(countedWorkouts([garmin, strava], "strava").map((w) => w.id)).toEqual(["s"]);
    expect(countedWorkouts([garmin, strava], "garmin").map((w) => w.id)).toEqual(["g"]);
  });
  it("a manual log linked to Strava isn't counted again when Garmin's copy wins", () => {
    const linked = { ...manual, matched_entry_id: "s" };
    expect(countedWorkouts([garmin, strava, linked], "manual").map((w) => w.id)).toEqual(["g"]);
    expect(countedWorkouts([garmin, strava, linked], "garmin").map((w) => w.id)).toEqual(["g"]);
  });
  it("Strava calories are used as reported and adjust targets", () => {
    expect(workoutNetKcal(strava, 80)).toMatchObject({ kcal: 520, basis: "wearable" });
    const a = computeAdjustment({ targets, settings: S({ primary_source: "strava", mode: "wearable" }), date: DATE, imported: null, workouts: [strava], bodyKg: 80 });
    expect(a.basis).toBe("workouts");
    expect(a.total).toBe(260);
    expect(a.adjusted.calories).toBe(2660);
  });
  it("Strava imports join manual-entry duplicate detection", () => {
    const rw = (w: WorkoutForAdjust): ReconcileWorkout => ({ id: w.id, activity: w.activity!, status: w.status, source: w.source, local_date: DATE, logged_at: w.logged_at!, duration_min: w.duration_min ?? null, distance_km: null });
    const pairs = findDuplicatePairs([rw(manual), rw(strava)], [], "strava");
    expect(pairs).toHaveLength(1);
    expect(pairs[0].imported.id).toBe("s");
  });
});

describe("workouts the primary source doesn't have", () => {
  const ids = (ws: WorkoutForAdjust[], ...a: [ActivitySettings["primary_source"], string | null]) => missingFromPrimary(ws, ...a).map((w) => w.id);
  const later = "2026-11-28T16:00:00Z";
  it("finds them in either direction, and they never raise the goal", () => {
    expect(ids([strava], "apple_health", null)).toEqual(["s"]);
    expect(ids([garmin], "strava", later)).toEqual(["g"]);
    expect(ids([{ ...garmin, id: "a", source: "apple_health", external_id: "x" }], "garmin", later)).toEqual(["a"]);
    expect(computeAdjustment({ targets, settings: S({ primary_source: "apple_health", mode: "wearable" }), date: DATE, imported: null, workouts: [strava], bodyKg: 80 }).total).toBe(0);
  });
  it("ignores copies of a session the primary has, even one the user excluded there", () => {
    expect(ids([garmin, strava], "garmin", later)).toEqual([]);
    expect(ids([{ ...garmin, excluded: true }, strava], "garmin", later)).toEqual([]);
  });
  it("ignores excluded workouts, ones counted through a manual entry, and a manual primary", () => {
    expect(ids([{ ...strava, excluded: true }], "garmin", later)).toEqual([]);
    expect(ids([strava, { ...manual, matched_entry_id: "s" }], "garmin", later)).toEqual([]);
    expect(ids([strava], "manual", null)).toEqual([]);
  });
  it("waits until Garmin has synced after the workout ended", () => {
    expect(ids([strava], "garmin", "2026-11-28T14:30:00Z")).toEqual([]);
    expect(ids([strava], "garmin", later)).toEqual(["s"]);
    expect(ids([strava], "garmin", null)).toEqual(["s"]); // not connected: nothing to wait for
  });
});

describe("AI never sees Strava data", () => {
  const ctx: ActivityContext = {
    goals: [],
    settings: [{ ...S({ primary_source: "strava", mode: "wearable" }), effective_from: "2026-01-01" }],
    imported: [],
    workouts: [
      { ...strava, local_date: DATE, activity: "running", duration_min: 40, distance_km: 8, logged_at: strava.logged_at! },
      { ...manual, id: "m-linked", matched_entry_id: "s", local_date: DATE, activity: "running", duration_min: 40, distance_km: null, logged_at: manual.logged_at! },
      { ...manual, id: "m-own", activity: "strength", local_date: DATE, duration_min: 30, distance_km: null, logged_at: "2026-11-28T18:00:00Z" },
      { ...garmin, local_date: DATE, activity: "running", duration_min: 40, distance_km: 8, logged_at: garmin.logged_at! },
    ],
    plans: new Map(),
    weights: [],
    startWeightKg: null,
    stravaExpiredOnOrBefore: "2000-01-01",
  };
  it("drops Strava workouts, entries reconciled against them, and a Strava primary source", () => {
    const safe = withoutStrava(ctx);
    expect(safe.workouts.map((w) => w.id).sort()).toEqual(["g", "m-own"]);
    expect(safe.settings[0]).toMatchObject({ primary_source: "manual", mode: "manual" });
    expect(ctx.workouts).toHaveLength(4); // the original is untouched
  });
});

describe("Strava's 7-day limit and past days' goals", () => {
  it("computes the cut-off date from the retention period", () => {
    expect(stravaExpiredOnOrBefore(new Date("2026-12-08T15:00:00Z"), 7)).toBe("2026-12-01");
  });

  it("within the limit, a Strava workout raises the goal as usual", () => {
    const a = computeAdjustment({ targets, settings: S({ primary_source: "strava", mode: "wearable" }), date: DATE, imported: null, workouts: [strava], bodyKg: 80, stravaExpiredOnOrBefore: "2000-01-01" });
    expect(a.expired).toBe(false);
    expect(a.total).toBeGreaterThan(0);
  });

  it("past the limit, the bonus is gone, flagged as expired, and leftover Strava rows are ignored", () => {
    const a = computeAdjustment({ targets, settings: S({ primary_source: "strava", mode: "wearable" }), date: DATE, imported: null, workouts: [strava], bodyKg: 80, stravaExpiredOnOrBefore: DATE });
    expect(a.expired).toBe(true);
    expect(a.total).toBe(0);
    expect(a.note).toMatch(/Strava/);
  });

  it("never expires days whose source isn't Strava, or a per-day amount the user entered", () => {
    expect(computeAdjustment({ targets, settings: S({ primary_source: "garmin", mode: "wearable" }), date: DATE, imported: null, workouts: [], stravaExpiredOnOrBefore: DATE }).expired).toBe(false);
    expect(computeAdjustment({ targets, settings: S({ primary_source: "strava", mode: "fixed" }), date: DATE, imported: null, workouts: [], stravaExpiredOnOrBefore: DATE }).expired).toBe(false);
    const own = computeAdjustment({ targets, settings: S({ primary_source: "strava", mode: "wearable" }), date: DATE, imported: null, workouts: [], dayOverride: 400, stravaExpiredOnOrBefore: DATE });
    expect(own.expired).toBe(false);
    expect(own.total).toBe(200);
  });

  it("an expired day over the base goal is not judged; met and under stay as they were", () => {
    const base = { date: "2026-11-20", today: "2026-12-08", goal: "maintain", entries: 4, target: 2700, markedComplete: true, activityExpired: true };
    expect(dayAchievement({ ...base, consumed: 3200 })).toBe("unjudged");
    expect(dayAchievement({ ...base, consumed: 2650 })).toBe("met");
    expect(dayAchievement({ ...base, consumed: 1500 })).toBe("missed");
    expect(dayAchievement({ ...base, consumed: 3200, activityExpired: false })).toBe("missed");
  });

  it("the Health Score doesn't score calories or macros on an expired day that's over the base goal", () => {
    const day = {
      date: "2026-11-20",
      goal: "maintain",
      status: "complete" as const,
      totals: { calories: 3200, protein_g: 180, carbs_g: 380, fat_g: 100, fiber_g: 30, sat_fat_g: 20, sodium_mg: 2000, fiberKnown: true },
      targets: { calories: 2700, protein_g: 180, carbs_g: 300, fat_g: 80, fiber_g: 30, water_ml: null, sat_fat_max_g: null, sodium_max_mg: null },
      water_ml: 0,
      tracksWater: false,
      plan: null,
      workoutsPlanned: 0,
      workoutsCompleted: 0,
      weight: { score: null, text: "" },
    };
    const expired = scoreDay({ ...day, activityExpired: true });
    expect(expired.components.find((c) => c.key === "calories")?.status).toBe("not_assessed");
    expect(expired.overall).toBeNull();
    expect(scoreDay(day).components.find((c) => c.key === "calories")?.status).toBe("assessed");
  });
});

