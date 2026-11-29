import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Profile } from "../api";
import { HttpError } from "../api";
import { ACTIVITIES, estimateWorkout, type Activity } from "../activity/exercise";
import { reconcileDates } from "../activity/reconcile-server";
import { bodyWeightForEstimates } from "../activity/server";
import { todayIn, zonedDateTimeToUtc } from "../dates";
import { ADAPT_VERSION, retargetFields, type Change } from "./adapt";
import { recordEfforts, RECORD_DISTANCES } from "./analytics";
import { prefsOf } from "./profile";
import { applyChanges, currentPlan, getRunner, loadWorkouts, normWorkout, proposeAdjustment, refreshFitness, WORKOUT_COLS } from "./server";
import type { PaceBias } from "./performance";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const feedbackInput = z.object({
  rpe: z.number().int().min(1).max(10).nullable().optional(),
  difficulty: z.number().int().min(-2).max(2).nullable().optional(),
  energy: z.enum(["low", "normal", "high"]).nullable().optional(),
  fatigue: z.enum(["fresh", "normal", "unusual", "very"]).nullable().optional(),
  pain: z.enum(["none", "mild", "affecting", "stopped"]).nullable().optional(),
  pain_detail: z.string().max(300).nullable().optional(),
  sleep: z.enum(["poor", "ok", "good"]).nullable().optional(),
  context: z.array(z.enum(["heat", "cold", "wind", "rain", "hills", "treadmill", "illness", "stress", "travel", "altitude"])).max(10).optional(),
  notes: z.string().max(1000).nullable().optional(),
});

export const splitInput = z.object({
  kind: z.enum(["rep", "split", "lap"]).default("rep"),
  distance_m: z.number().positive().max(100000).nullable().optional(),
  duration_s: z.number().positive().max(86400).nullable().optional(),
  avg_hr: z.number().int().min(30).max(240).nullable().optional(),
  recovery_s: z.number().min(0).max(7200).nullable().optional(),
  recovery_m: z.number().min(0).max(10000).nullable().optional(),
  completed: z.boolean().default(true),
  notes: z.string().max(200).nullable().optional(),
});

export const resultInput = z.object({
  client_request_id: z.string().uuid(),
  workout_id: z.string().uuid().nullable().optional(),
  activity_id: z.string().uuid().nullable().optional(),
  activity_type: z.enum(["running", "walking", "hiking", "cycling", "strength", "swimming", "elliptical", "rowing", "hiit", "mobility", "other"]).default("running"),
  local_date: isoDate,
  start_time: z.string().regex(/^\d{1,2}:\d{2}$/).nullable().optional(),
  completion: z.enum(["as_planned", "modified", "partial", "unplanned", "race"]).default("as_planned"),
  distance_km: z.number().min(0).max(400).nullable().optional(),
  moving_s: z.number().positive().max(400000).nullable().optional(),
  elapsed_s: z.number().positive().max(400000).nullable().optional(),
  pace_s_per_km: z.number().min(100).max(3000).nullable().optional(),
  avg_hr: z.number().int().min(30).max(240).nullable().optional(),
  max_hr: z.number().int().min(30).max(240).nullable().optional(),
  elevation_gain_m: z.number().min(0).max(20000).nullable().optional(),
  calories: z.number().min(0).max(15000).nullable().optional(),
  source: z.enum(["manual", "screenshot", "quick"]).default("manual"),
  treadmill: z.boolean().optional(),
  notes: z.string().max(1000).nullable().optional(),
  splits: z.array(splitInput).max(200).optional(),
  feedback: feedbackInput.optional(),
  strength_sets: z.array(z.object({ exercise_key: z.string().min(1).max(60), set_index: z.number().int().min(0).max(20), reps: z.number().int().min(0).max(200).nullable().optional(), weight_kg: z.number().min(0).max(500).nullable().optional(), duration_s: z.number().min(0).max(3600).nullable().optional(), rpe: z.number().int().min(1).max(10).nullable().optional(), skipped: z.boolean().optional() })).max(120).optional(),
});
export type ResultInput = z.infer<typeof resultInput>;

const FUEL_ACTIVITY: Record<string, Activity> = { running: "running", walking: "walking", hiking: "hiking", cycling: "cycling", strength: "strength", swimming: "swimming", elliptical: "elliptical", rowing: "rowing", hiit: "hiit", other: "other" };

/**
 * Save a completed workout. The prescription is never overwritten. The run
 * becomes (or links to) ONE canonical activity record in Fuel so nutrition
 * adjustments count it exactly once.
 */
export async function saveResult(supabase: SupabaseClient, profile: Profile, b: ResultInput) {
  const { data: dup } = await supabase.from("workout_results").select("id").eq("client_request_id", b.client_request_id).maybeSingle();
  if (dup) return { id: dup.id as string, duplicate: true, adjustments: 0 };
  const today = todayIn(profile.timezone);
  if (b.local_date > today) throw new HttpError(400, "future", "You can't log a workout in the future.");

  // Derive the missing one of distance / time / pace, marking what was calculated.
  const prov: Record<string, string> = {};
  let distance = b.distance_km ?? null;
  let moving = b.moving_s ?? null;
  let pace = b.pace_s_per_km ?? null;
  const entered = b.source === "screenshot" ? "extracted" : "entered";
  if (distance !== null) prov.distance_km = entered;
  if (moving !== null) prov.moving_s = entered;
  if (pace !== null) prov.avg_pace_s_per_km = entered;
  if (distance && moving && !pace) {
    pace = moving / distance;
    prov.avg_pace_s_per_km = "calculated";
  } else if (distance && pace && !moving) {
    moving = pace * distance;
    prov.moving_s = "calculated";
  } else if (moving && pace && !distance) {
    distance = Math.round((moving / pace) * 1000) / 1000;
    prov.distance_km = "calculated";
  }
  for (const k of ["avg_hr", "max_hr", "elevation_gain_m", "calories", "elapsed_s"] as const) if (b[k] !== null && b[k] !== undefined) prov[k] = entered;

  let workout: ReturnType<typeof normWorkout> | null = null;
  if (b.workout_id) {
    const raw = (await supabase.from("scheduled_workouts").select(WORKOUT_COLS).eq("id", b.workout_id).maybeSingle()).data;
    if (!raw) throw new HttpError(404, "not_found", "Workout not found.");
    workout = normWorkout(raw);
    const { data: existing } = await supabase.from("workout_results").select("id").eq("workout_id", workout.id).maybeSingle();
    if (existing) throw new HttpError(409, "already_logged", "This workout already has a result — edit it instead.");
  }

  // ---- canonical activity
  let activityId: string | null = null;
  let retainUntil: string | null = null;
  const startTime = b.start_time ?? "12:00";
  const loggedAt = zonedDateTimeToUtc(b.local_date, startTime, profile.timezone).toISOString();
  if (b.activity_id) {
    const { data: a } = await supabase.from("exercise_entries").select("id, retain_until").eq("id", b.activity_id).maybeSingle();
    if (!a) throw new HttpError(404, "activity_not_found", "Activity not found.");
    const { data: used } = await supabase.from("workout_results").select("id").eq("activity_id", a.id).maybeSingle();
    if (used) throw new HttpError(409, "activity_used", "That activity is already linked to a workout.");
    activityId = a.id;
    retainUntil = a.retain_until ?? null;
  } else if (b.activity_type !== "mobility") {
    const fuelActivity = FUEL_ACTIVITY[b.activity_type] ?? "other";
    const bw = await bodyWeightForEstimates(supabase);
    const est = estimateWorkout({ activity: (ACTIVITIES as readonly string[]).includes(fuelActivity) ? fuelActivity : "other", weightKg: bw.kg, durationMin: moving ? moving / 60 : b.elapsed_s ? b.elapsed_s / 60 : null, distanceKm: distance, intensity: null });
    const calories = b.calories ?? est?.kcal ?? null;
    const caloriesSource = b.calories !== null && b.calories !== undefined ? "manual" : "estimate";
    const linked = workout?.exercise_entry_id ? (await supabase.from("exercise_entries").select("id, status, matched_entry_id").eq("id", workout.exercise_entry_id).maybeSingle()).data : null;
    const patch = { activity: fuelActivity, status: "completed", duration_min: moving ? Math.round((moving / 60) * 10) / 10 : b.elapsed_s ? Math.round((b.elapsed_s / 60) * 10) / 10 : null, distance_km: distance, calories, calories_source: caloriesSource, estimate: est && caloriesSource === "estimate" ? { ...est, bodyWeightSource: bw.source } : null, logged_at: loggedAt, local_date: b.local_date, completed_at: loggedAt, note: `Fuel Run: ${workout?.title ?? "Unplanned " + b.activity_type}`.slice(0, 500), updated_at: new Date().toISOString() };
    if (linked?.matched_entry_id) {
      // A watch already synced this session: link to it rather than adding a second record.
      activityId = linked.matched_entry_id;
      const { data: imp } = await supabase.from("exercise_entries").select("retain_until").eq("id", activityId).maybeSingle();
      retainUntil = imp?.retain_until ?? null;
    } else if (linked && (linked.status === "planned" || linked.status === "cancelled")) {
      const { error } = await supabase.from("exercise_entries").update(patch).eq("id", linked.id);
      if (error) throw error;
      activityId = linked.id;
    } else {
      const { data: created, error } = await supabase.from("exercise_entries").insert({ ...patch, user_id: profile.id, source: "manual" }).select("id").single();
      if (error) throw error;
      activityId = created.id;
    }
    // Same session already imported from a watch? Fuel's reconciliation counts it once.
    await reconcileDates(supabase, profile.id, [b.local_date]);
    const { data: after } = await supabase.from("exercise_entries").select("matched_entry_id").eq("id", activityId).maybeSingle();
    if (after?.matched_entry_id) {
      const { data: used } = await supabase.from("workout_results").select("id").eq("activity_id", after.matched_entry_id).maybeSingle();
      if (!used) activityId = after.matched_entry_id;
    }
  }

  const completion = workout ? (workout.kind === "race" ? "race" : b.completion === "unplanned" ? "as_planned" : b.completion) : b.completion === "race" ? "race" : "unplanned";
  const { data: res, error } = await supabase
    .from("workout_results")
    .insert({
      user_id: profile.id,
      client_request_id: b.client_request_id,
      workout_id: workout?.id ?? null,
      activity_id: activityId,
      local_date: b.local_date,
      started_at: b.start_time ? loggedAt : null,
      activity_type: b.activity_type,
      completion,
      distance_km: distance,
      moving_s: moving,
      elapsed_s: b.elapsed_s ?? null,
      avg_pace_s_per_km: pace ? Math.round(pace * 100) / 100 : null,
      avg_hr: b.avg_hr ?? null,
      max_hr: b.max_hr ?? null,
      elevation_gain_m: b.elevation_gain_m ?? null,
      calories: b.calories ?? null,
      source: b.source,
      provenance: { ...prov, treadmill: Boolean(b.treadmill) },
      notes: b.notes ?? null,
      retain_until: retainUntil,
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") throw new HttpError(409, "duplicate", "This workout or activity was already logged.");
    throw error;
  }
  const resultId = res.id as string;

  if (b.splits?.length) {
    const { error: se } = await supabase.from("workout_splits").insert(b.splits.map((s, i) => ({ user_id: profile.id, result_id: resultId, position: i, kind: s.kind, distance_m: s.distance_m ?? null, duration_s: s.duration_s ?? null, avg_hr: s.avg_hr ?? null, recovery_s: s.recovery_s ?? null, recovery_m: s.recovery_m ?? null, completed: s.completed, source: b.source === "screenshot" ? "screenshot" : "manual", notes: s.notes ?? null })));
    if (se) throw se;
  }
  if (b.feedback && Object.values(b.feedback).some((v) => v !== null && v !== undefined && !(Array.isArray(v) && !v.length))) {
    await supabase.from("workout_feedback").insert({ user_id: profile.id, result_id: resultId, ...b.feedback, context: b.feedback.context ?? (b.treadmill ? ["treadmill"] : []) });
  }
  if (b.strength_sets?.length) {
    await supabase.from("strength_logs").insert(b.strength_sets.map((s) => ({ user_id: profile.id, workout_id: workout?.id ?? null, result_id: resultId, local_date: b.local_date, exercise_key: s.exercise_key, set_index: s.set_index, reps: s.reps ?? null, weight_kg: s.weight_kg ?? null, duration_s: s.duration_s ?? null, rpe: s.rpe ?? null, skipped: Boolean(s.skipped) })));
  }
  if (workout) await supabase.from("scheduled_workouts").update({ status: completion === "partial" ? "partial" : "completed" }).eq("id", workout.id);

  await afterResult(supabase, profile, { resultId, workout, completion, distance, moving, elapsed: b.elapsed_s ?? null, date: b.local_date, treadmill: Boolean(b.treadmill), splits: b.splits ?? [] });
  return { id: resultId, duplicate: false, activityId };
}

/** Records, race results and fitness updates after a result is saved or linked. */
export async function afterResult(supabase: SupabaseClient, profile: Profile, r: { resultId: string; workout: { type: string; race_id: string | null; title: string } | null; completion: string; distance: number | null; moving: number | null; elapsed: number | null; date: string; treadmill: boolean; splits: Array<{ kind: string; distance_m?: number | null; duration_s?: number | null }> }) {
  // Personal records (only from well-supported data)
  if (r.distance) {
    const efforts = recordEfforts({ distance_km: r.distance, moving_s: r.moving, elapsed_s: r.elapsed, treadmill: r.treadmill }, r.splits.map((s, i) => ({ kind: s.kind, distance_m: s.distance_m ?? null, duration_s: s.duration_s ?? null, position: i })));
    const { data: existing } = await supabase.from("personal_records").select("id, record_type, duration_s, value");
    for (const e of efforts) {
      const best = (existing ?? []).filter((x) => x.record_type === e.key).reduce<number | null>((m, x) => (m === null || Number(x.duration_s) < m ? Number(x.duration_s) : m), null);
      if (best === null || e.seconds < best) await supabase.from("personal_records").insert({ user_id: profile.id, record_type: e.key, distance_km: RECORD_DISTANCES.find((d) => d.key === e.key)!.km, duration_s: e.seconds, achieved_on: r.date, source: r.completion === "race" ? "race" : "auto", result_id: r.resultId, notes: e.method === "splits" ? "From split data" : null });
    }
    const longest = (existing ?? []).filter((x) => x.record_type === "longest_run").reduce((m, x) => Math.max(m, Number(x.value ?? 0)), 0);
    if (r.distance > longest && !r.treadmill) await supabase.from("personal_records").insert({ user_id: profile.id, record_type: "longest_run", distance_km: r.distance, value: r.distance, duration_s: r.moving, achieved_on: r.date, source: "auto", result_id: r.resultId });
  }
  // Races & time trials are benchmarks; they may update fitness and paces.
  const isBenchmark = r.distance && (r.elapsed ?? r.moving) && (r.completion === "race" || r.workout?.type === "time_trial") && r.distance >= 1.5;
  if (r.workout?.race_id && r.completion === "race") await supabase.from("races").update({ status: "completed", result_time_s: r.elapsed ?? r.moving, result_id: r.resultId }).eq("id", r.workout.race_id);
  if (isBenchmark) {
    await supabase.from("runner_benchmarks").insert({ user_id: profile.id, distance_km: r.distance, duration_s: r.elapsed ?? r.moving, performed_on: r.date, effort: r.completion === "race" ? "race" : "time_trial", label: r.workout?.title ?? null, source: r.completion === "race" ? "race" : "workout", result_id: r.resultId });
    await proposePaceUpdate(supabase, profile, "New benchmark result");
  }
}

/**
 * After a new benchmark: small changes (< 1 index point) update paces
 * automatically (if allowed); bigger changes are proposed for approval.
 */
export async function proposePaceUpdate(supabase: SupabaseClient, profile: Profile, reason: string) {
  const today = todayIn(profile.timezone);
  const { est, prev } = await refreshFitness(supabase, profile.id, today, reason, { apply: false });
  if (!est.index || prev === est.index) return null;
  const plan = await currentPlan(supabase);
  const runner = await getRunner(supabase);
  const prefs = prefsOf(runner);
  const delta = prev ? est.index - prev : 99;
  const apply = async () => refreshFitness(supabase, profile.id, today, reason);
  if (!plan) return apply();
  const future = (await loadWorkouts(supabase, plan.id, today)).filter((w) => w.status === "scheduled" && w.kind === "run" && "zones" in w.targets);
  const changes: Change[] = future.map((w) => ({ id: w.id, expected_revision: w.revision, before: { targets: w.targets, planned_distance_km: w.planned_distance_km, distance_estimated_km: w.distance_estimated_km, planned_duration_min: w.planned_duration_min }, fields: retargetFields(w, est.index!, prefs.paceBias as PaceBias) }));
  const pct = prev ? Math.round(Math.abs(delta / prev) * 1000) / 10 : null;
  const proposal = {
    rule: "benchmark_pace",
    trigger: "benchmark",
    trigger_ref: `bench:${today}:${est.index}`,
    classification: Math.abs(delta) < 1 && prev ? ("minor" as const) : ("major" as const),
    title: delta > 0 ? "Faster training paces from your latest result" : "Easier training paces from your latest result",
    reason: `${est.basis.note} ${prev ? `Your fitness estimate moved from ${prev} to ${est.index}${pct ? ` (about ${pct}%)` : ""}.` : ""} Training paces follow your current fitness, not your goal.`,
    effect: `${changes.length} upcoming runs get updated pace targets. Completed workouts are unchanged.`,
    changes,
    dedupe_key: `bench:${est.index}:${today}`,
    meta: { fitnessIndex: est.index, previousIndex: prev },
  };
  if (proposal.classification === "minor" && prefs.autoAdjust) {
    await apply();
    if (changes.length) await applyChanges(supabase, plan.id, changes, { ...proposal, status: "applied", algorithm_version: ADAPT_VERSION, alternative: proposal.meta }).catch(() => undefined);
  } else {
    await supabase.from("runner_fitness_estimates").insert({ user_id: profile.id, index_value: est.index, confidence: est.confidence, basis: est.basis, reason: `${reason} (awaiting approval)`, method_version: "perf-1" });
    await proposeAdjustment(supabase, profile.id, plan.id, proposal);
  }
  return est;
}
