import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { differenceInYears, parseISO } from "date-fns";
import type { Profile } from "../api";
import { HttpError, logAppError } from "../api";
import { estimateWorkout } from "../activity/exercise";
import { bodyWeightForEstimates } from "../activity/server";
import { addDaysIso, todayIn, zonedDateTimeToUtc } from "../dates";
import { ADAPT_VERSION, evaluate, reverseChanges, type Change, type PlanWorkout, type Proposal, type ResultWithFeedback } from "./adapt";
import { pairActivities } from "./analytics";
import { assessRunner, type Experience } from "./catalog";
import { estimateFitness, type Benchmark, type PaceBias } from "./performance";
import { type PlanDraft, type PlanInput, type RaceInput } from "./plan";
import { prefsOf, type OnboardingInput, type RunnerProfileRow } from "./profile";
import type { StrengthPrefs } from "./strength";
import type { Ability } from "./workouts";

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export const WORKOUT_COLS = "id, plan_id, week_id, plan_version, scheduled_date, kind, type, title, phase, planned_distance_km, distance_estimated_km, planned_duration_min, difficulty, is_key, purpose, structure, targets, session, race_id, status, suspended, moved_from, exercise_entry_id, revision, notes";

export interface WorkoutRow extends PlanWorkout {
  plan_id: string;
  plan_version: number;
  week_id: string | null;
  session: Record<string, unknown> | null;
  race_id: string | null;
  moved_from: string | null;
  exercise_entry_id: string | null;
  notes: string | null;
}

export function normWorkout(r: Record<string, unknown>): WorkoutRow {
  return { ...(r as unknown as WorkoutRow), planned_distance_km: n(r.planned_distance_km), distance_estimated_km: Number(r.distance_estimated_km ?? 0), planned_duration_min: n(r.planned_duration_min), difficulty: n(r.difficulty) };
}

export interface PlanRow {
  id: string;
  goal_type: string;
  title: string;
  race_id: string | null;
  start_date: string;
  end_date: string;
  status: "active" | "paused" | "completed" | "archived";
  methodology_version: string;
  current_version: number;
  inputs: Record<string, unknown>;
  summary: PlanDraft["summary"];
  explanation: string | null;
  explanation_ai: boolean;
  created_at: string;
  paused_at: string | null;
}

export async function getRunner(supabase: SupabaseClient): Promise<RunnerProfileRow | null> {
  const { data } = await supabase.from("runner_profiles").select("*").maybeSingle();
  return (data as RunnerProfileRow) ?? null;
}

export async function currentPlan(supabase: SupabaseClient): Promise<PlanRow | null> {
  const { data } = await supabase.from("training_plans").select("*").in("status", ["active", "paused"]).maybeSingle();
  return (data as PlanRow) ?? null;
}

export async function loadWorkouts(supabase: SupabaseClient, planId: string, from?: string, to?: string): Promise<WorkoutRow[]> {
  let q = supabase.from("scheduled_workouts").select(WORKOUT_COLS).eq("plan_id", planId).order("scheduled_date").order("kind");
  if (from) q = q.gte("scheduled_date", from);
  if (to) q = q.lte("scheduled_date", to);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []).map(normWorkout);
}

export function ageOf(birth: string | null | undefined, today: string): number | null {
  if (!birth) return null;
  const a = differenceInYears(parseISO(today), parseISO(birth));
  return a > 5 && a < 110 ? a : null;
}

// ---------------------------------------------------------------------------------------- fitness

export async function loadBenchmarks(supabase: SupabaseClient): Promise<Benchmark[]> {
  const { data } = await supabase.from("runner_benchmarks").select("distance_km, duration_s, performed_on, effort").order("performed_on", { ascending: false }).limit(30);
  return (data ?? []).map((b) => ({ distance_km: Number(b.distance_km), duration_s: Number(b.duration_s), performed_on: b.performed_on, effort: b.effort }));
}

/** Recompute the fitness estimate from benchmarks; record history when it changes. */
export async function refreshFitness(supabase: SupabaseClient, userId: string, today: string, reason: string, opts: { apply?: boolean } = {}) {
  const runner = await getRunner(supabase);
  const est = estimateFitness(await loadBenchmarks(supabase), today, { easyPace: runner?.baseline?.easyPace ?? null, interruptedWeeks: runner?.baseline?.weeksOff ?? 0 });
  const prev = runner?.fitness?.index ?? null;
  const changed = est.index !== prev;
  if (changed && opts.apply !== false) {
    await supabase.from("runner_fitness_estimates").insert({ user_id: userId, index_value: est.index, confidence: est.confidence, basis: est.basis, reason: reason.slice(0, 200), method_version: "perf-1" });
    await supabase.from("runner_profiles").update({ fitness: { index: est.index, confidence: est.confidence, note: est.basis.note, updated_at: new Date().toISOString(), previousIndex: prev } }).eq("user_id", userId);
  }
  return { est, prev, changed };
}

// ---------------------------------------------------------------------------------------- plan creation

export function planInputFromOnboarding(o: OnboardingInput, ability: Ability, returning: boolean, index: number | null, today: string, age: number | null, race: RaceInput | null, secondary: RaceInput[]): PlanInput {
  const goal = o.goal === "maintain" && o.maintainVariant && o.maintainVariant !== "maintain" ? o.maintainVariant : o.goal;
  const unavailableDates: string[] = [];
  for (const u of o.unavailable ?? []) for (let d = u.start; d <= u.end && unavailableDates.length < 400; d = addDaysIso(d, 1)) unavailableDates.push(d);
  const avoid = new Set(o.health.avoid ?? []);
  const strength: PlanInput["strength"] =
    o.strength.mode === "fuel" || o.strength.mode === "combined"
      ? { mode: o.strength.mode, sessions: o.strength.sessions || 1, placement: o.strength.placement, prefs: { location: o.strength.location, equipment: o.strength.equipment as StrengthPrefs["equipment"], minutes: o.strength.minutes, level: o.strength.level as 1 | 2 | 3, exclusions: [...avoid] } }
      : null;
  return {
    goal,
    race,
    secondaryRaces: secondary,
    custom: o.custom ?? null,
    startDate: o.startDate && o.startDate >= today ? o.startDate : today,
    weeksOverride: o.preferences.durationWeeks ?? null,
    ability,
    returning,
    weeksOff: o.baseline.weeksOff ?? 0,
    age,
    weeklyKm: o.baseline.weeklyKm,
    longestKm: o.baseline.longestKm,
    runsPerWeek: o.baseline.runsPerWeek,
    availableDays: o.availability.days,
    longRunDay: o.availability.longRunDay ?? null,
    maxWeekdayMin: o.availability.maxWeekdayMin ?? null,
    maxWeekendMin: o.availability.maxWeekendMin ?? null,
    limitedDays: o.availability.limitedDays ?? [],
    volume: o.preferences.volume,
    intensity: o.preferences.intensity,
    paceBias: o.preferences.paceBias,
    fitnessIndex: index,
    easyPace: o.baseline.easyPace ?? null,
    prefersTime: o.preferences.prefersTime || o.preferences.method === "effort",
    strength,
    mobility: { sessions: o.strength.mobility },
    limitations: { avoidHills: avoid.has("hills"), avoidSpeed: avoid.has("speed"), painNow: o.health.pain === "affecting" },
    unavailableDates,
    trail: (o.availability.environments ?? []).includes("trail") || o.race?.terrain === "trail",
  };
}

export function assessFrom(o: OnboardingInput, index: number | null, age: number | null, units: "imperial" | "metric" = "metric") {
  return assessRunner({
    fmtKm: (km) => (units === "imperial" ? `${Math.round(km / 1.609344)} mi` : `${Math.round(km)} km`),
    experience: o.experience as Experience,
    runsPerWeek: o.baseline.runsPerWeek,
    weeklyKm: o.baseline.weeklyKm,
    peakWeeklyKm: o.baseline.peakWeeklyKm ?? null,
    consistentWeeks: o.baseline.consistentWeeks ?? null,
    longestKm: o.baseline.longestKm,
    weeksOff: o.baseline.weeksOff ?? 0,
    index,
    age,
    injured: o.health.pain === "affecting",
    returningFromInjury: o.health.returning || o.health.recentInjury,
    usesRunWalk: o.baseline.runWalk,
  });
}

/** Persist a generated plan atomically (archives the previous one), then link planned nutrition. */
export async function savePlan(supabase: SupabaseClient, profile: Profile, draft: PlanDraft, raceId: string | null, inputs: Record<string, unknown>) {
  const { data, error } = await supabase.rpc("fr_create_plan", {
    p_plan: { goal_type: draft.goal_type, title: draft.title, race_id: raceId, start_date: draft.start_date, end_date: draft.end_date, methodology_version: draft.methodology_version, inputs, summary: draft.summary },
    p_weeks: draft.weeks,
    p_workouts: draft.workouts,
  });
  if (error) throw error;
  const planId = data as string;
  await syncNutrition(supabase, profile, planId).catch((e) => logAppError("app", "Fuel Run nutrition sync failed", { userId: profile.id, detail: { msg: String(e?.message ?? e).slice(0, 120) } }));
  return planId;
}

// ---------------------------------------------------------------------------------------- applying changes

/** Apply a change set atomically through fr_apply_changes. Returns the new plan version. */
export async function applyChanges(supabase: SupabaseClient, planId: string, changes: Change[], adjustment: Record<string, unknown>) {
  const payload = changes.map((c) => ({ op: c.op ?? "update", id: c.id, expected_revision: c.expected_revision, fields: c.fields }));
  const stored = changes.map((c) => ({ ...c, revision_after: c.op === "insert" ? 1 : c.expected_revision + 1 }));
  const { data, error } = await supabase.rpc("fr_apply_changes", { p_plan: planId, p_changes: payload, p_adjustment: { ...adjustment, changes: stored } });
  if (error) throw error;
  return data as { version: number; adjustment_id: string };
}

/** Record a proposal for the user to review (major) — nothing changes yet. */
export async function proposeAdjustment(supabase: SupabaseClient, userId: string, planId: string, p: Proposal) {
  const { error } = await supabase.from("training_adjustments").insert({
    user_id: userId,
    plan_id: planId,
    trigger: p.trigger,
    trigger_ref: p.trigger_ref ?? null,
    classification: p.classification,
    status: "proposed",
    title: p.title,
    reason: p.reason,
    effect: p.effect,
    changes: p.changes,
    alternative: p.meta ?? null,
    rule: p.rule,
    algorithm_version: ADAPT_VERSION,
    dedupe_key: p.dedupe_key,
  });
  return !error;
}

/**
 * Run the deterministic evaluation for the current plan and act on it:
 * safety changes apply at once; minor ones apply automatically when allowed;
 * major ones become proposals awaiting approval. Duplicate triggers are ignored.
 */
export async function evaluatePlan(supabase: SupabaseClient, profile: Profile) {
  const plan = await currentPlan(supabase);
  if (!plan) return { applied: 0, proposed: 0 };
  const runner = await getRunner(supabase);
  const prefs = prefsOf(runner);
  const today = todayIn(profile.timezone);
  const [workouts, resultsRes] = await Promise.all([
    loadWorkouts(supabase, plan.id, addDaysIso(today, -21), addDaysIso(today, 21)),
    supabase.from("workout_results").select("id, workout_id, local_date, activity_type, completion, distance_km, moving_s, source, workout_feedback(rpe, difficulty, fatigue, pain, energy, context), scheduled_workouts(type)").gte("local_date", addDaysIso(today, -28)).order("local_date", { ascending: false }),
  ]);
  const results: ResultWithFeedback[] = (resultsRes.data ?? []).map((r) => {
    const fb = (Array.isArray(r.workout_feedback) ? r.workout_feedback[0] : r.workout_feedback) as ResultWithFeedback["feedback"];
    const sw = (Array.isArray(r.scheduled_workouts) ? r.scheduled_workouts[0] : r.scheduled_workouts) as { type: string } | null;
    return { id: r.id, workout_id: r.workout_id, local_date: r.local_date, activity_type: r.activity_type, completion: r.completion, distance_km: n(r.distance_km), moving_s: n(r.moving_s), workout_type: sw?.type ?? null, feedback: fb ?? null };
  });
  const proposals = evaluate({ today, ability: (runner?.ability ?? "recreational") as Ability, workouts, results, raceDate: (plan.summary as { raceKm?: number | null })?.raceKm ? plan.end_date : null, paused: plan.status === "paused", fitnessIndex: runner?.fitness?.index ?? null, paceBias: prefs.paceBias as PaceBias });
  let applied = 0;
  let proposed = 0;
  for (const p of proposals) {
    const auto = p.classification === "safety" || (p.classification === "minor" && (prefs.autoAdjust || p.rule === "missed"));
    try {
      if (auto) {
        // Missed-workout bookkeeping with the user's auto-adjust off: only mark missed, never move.
        const changes: Change[] = p.rule === "missed" && !prefs.autoAdjust ? p.changes.filter((c) => c.id === p.trigger_ref).map((c) => ({ ...c, fields: { status: "missed" }, before: { status: "scheduled" } })) : p.changes;
        await applyChanges(supabase, plan.id, changes, { trigger: p.trigger, trigger_ref: p.trigger_ref, classification: p.classification, status: "applied", title: p.title, reason: p.reason, effect: p.effect, rule: p.rule, algorithm_version: ADAPT_VERSION, dedupe_key: p.dedupe_key, alternative: p.meta ?? null });
        applied++;
      } else if (await proposeAdjustment(supabase, profile.id, plan.id, p)) proposed++;
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code !== "23505" && code !== "40001") await logAppError("app", "Fuel Run evaluation failed", { userId: profile.id, detail: { rule: p.rule, code } });
    }
  }
  if (applied) await syncNutrition(supabase, profile, plan.id).catch(() => undefined);
  return { applied, proposed };
}

/** Approve (apply), decline or undo an adjustment. Undo reverses only workouts nobody has touched since. */
export async function decideAdjustment(supabase: SupabaseClient, profile: Profile, id: string, action: "approve" | "decline" | "undo") {
  const { data: adj } = await supabase.from("training_adjustments").select("*").eq("id", id).maybeSingle();
  if (!adj) throw new HttpError(404, "not_found", "Adjustment not found.");
  const plan = await currentPlan(supabase);
  if (!plan || plan.id !== adj.plan_id) throw new HttpError(409, "stale", "This adjustment belongs to a plan that's no longer active.");
  if (action === "decline") {
    if (adj.status !== "proposed") throw new HttpError(409, "decided", "This adjustment was already handled.");
    await supabase.from("training_adjustments").update({ status: "declined", decided_at: new Date().toISOString() }).eq("id", id);
    return { status: "declined" };
  }
  const changes = (adj.changes ?? []) as Array<Change & { revision_after?: number }>;
  const ids = changes.map((c) => c.id);
  const current = ids.length ? await supabase.from("scheduled_workouts").select("id, revision, status").in("id", ids) : { data: [] };
  const byId = new Map((current.data ?? []).map((w) => [w.id, w]));
  if (action === "approve") {
    if (adj.status !== "proposed") throw new HttpError(409, "decided", "This adjustment was already handled.");
    // Re-base on current revisions; skip workouts completed meanwhile.
    const live = changes.filter((c) => byId.get(c.id) && !["completed", "partial"].includes(byId.get(c.id)!.status)).map((c) => ({ ...c, expected_revision: byId.get(c.id)!.revision }));
    await applyChanges(supabase, plan.id, live, { id, status: "applied", title: adj.title, algorithm_version: adj.algorithm_version });
    if ((adj.rule === "easier_trend" || adj.rule === "benchmark_pace") && adj.alternative?.fitnessIndex) {
      await supabase.from("runner_profiles").update({ fitness: { index: adj.alternative.fitnessIndex, confidence: "moderate", note: "Updated from consistent workout feedback.", updated_at: new Date().toISOString(), previousIndex: adj.alternative.previousIndex ?? null } }).eq("user_id", profile.id);
      await supabase.from("runner_fitness_estimates").insert({ user_id: profile.id, index_value: adj.alternative.fitnessIndex, confidence: "moderate", basis: { kind: "workouts" }, reason: "Approved pace update from workout feedback", method_version: "perf-1" });
    }
    await syncNutrition(supabase, profile, plan.id).catch(() => undefined);
    return { status: "applied" };
  }
  if (adj.status !== "applied") throw new HttpError(409, "not_applied", "Only applied adjustments can be undone.");
  const reversible = reverseChanges(changes).filter((c) => {
    const w = byId.get(c.id);
    return w && w.revision === c.expected_revision && !["completed", "partial"].includes(w.status);
  });
  if (!reversible.length) throw new HttpError(409, "not_reversible", "These workouts have changed or been completed since, so there's nothing left to undo.");
  await applyChanges(supabase, plan.id, reversible, { trigger: "undo", trigger_ref: id, classification: "minor", status: "applied", title: `Undid: ${adj.title}`.slice(0, 160), reason: "You undid this adjustment.", rule: "undo", algorithm_version: ADAPT_VERSION });
  await supabase.from("training_adjustments").update({ status: "undone", undone_at: new Date().toISOString() }).eq("id", id);
  await syncNutrition(supabase, profile, plan.id).catch(() => undefined);
  return { status: "undone", restored: reversible.length, skipped: changes.length - reversible.length };
}

// ---------------------------------------------------------------------------------------- nutrition link

/**
 * Keep Fuel's activity records in step with the plan for the next 7 days:
 * each scheduled run/strength session has one "planned" exercise entry (Fuel's
 * existing provisional mechanism). When the user logs the run or a watch syncs
 * it, that same record is completed or linked — calories are counted once by
 * Fuel's existing engine, which respects the user's own adjustment settings.
 */
export async function syncNutrition(supabase: SupabaseClient, profile: Profile, planId: string) {
  const runner = await getRunner(supabase);
  const prefs = prefsOf(runner);
  const today = todayIn(profile.timezone);
  const end = addDaysIso(today, 6);
  const { data: ws } = await supabase.from("scheduled_workouts").select("id, scheduled_date, kind, type, title, status, suspended, planned_distance_km, planned_duration_min, exercise_entry_id").eq("plan_id", planId).gte("scheduled_date", addDaysIso(today, -1)).lte("scheduled_date", end);
  const linked = (ws ?? []).filter((w) => w.exercise_entry_id).map((w) => w.exercise_entry_id as string);
  const { data: entries } = linked.length ? await supabase.from("exercise_entries").select("id, status, local_date, matched_entry_id").in("id", linked) : { data: [] };
  const entryById = new Map((entries ?? []).map((e) => [e.id, e]));
  let bw: Awaited<ReturnType<typeof bodyWeightForEstimates>> | null = null;
  for (const w of ws ?? []) {
    const e = w.exercise_entry_id ? entryById.get(w.exercise_entry_id) : null;
    const wantPlanned = prefs.nutritionLink && w.status === "scheduled" && !w.suspended && (w.kind === "run" || w.kind === "strength") && w.scheduled_date >= today;
    if (e && e.status === "planned") {
      if (!wantPlanned) await supabase.from("exercise_entries").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", e.id);
      else {
        bw ??= await bodyWeightForEstimates(supabase);
        const est = estimateWorkout({ activity: w.kind === "strength" ? "strength" : "running", weightKg: bw.kg, durationMin: n(w.planned_duration_min), distanceKm: w.kind === "run" ? n(w.planned_distance_km) : null, intensity: w.kind === "strength" ? "moderate" : null });
        await supabase.from("exercise_entries").update({ local_date: w.scheduled_date, logged_at: zonedDateTimeToUtc(w.scheduled_date, "07:00", profile.timezone).toISOString(), duration_min: n(w.planned_duration_min), distance_km: w.kind === "run" ? n(w.planned_distance_km) : null, calories: est?.kcal ?? null, estimate: est ? { ...est, bodyWeightSource: bw.source } : null, updated_at: new Date().toISOString() }).eq("id", e.id).eq("status", "planned");
      }
      continue;
    }
    if (e && e.status === "cancelled" && wantPlanned) {
      await supabase.from("exercise_entries").update({ status: "planned", updated_at: new Date().toISOString() }).eq("id", e.id);
      continue;
    }
    if (!e && wantPlanned) {
      bw ??= await bodyWeightForEstimates(supabase);
      const est = estimateWorkout({ activity: w.kind === "strength" ? "strength" : "running", weightKg: bw.kg, durationMin: n(w.planned_duration_min), distanceKm: w.kind === "run" ? n(w.planned_distance_km) : null, intensity: w.kind === "strength" ? "moderate" : null });
      const { data: created } = await supabase
        .from("exercise_entries")
        .insert({ user_id: profile.id, activity: w.kind === "strength" ? "strength" : "running", status: "planned", duration_min: n(w.planned_duration_min), distance_km: w.kind === "run" ? n(w.planned_distance_km) : null, calories: est?.kcal ?? null, calories_source: "estimate", estimate: est ? { ...est, bodyWeightSource: bw.source } : null, logged_at: zonedDateTimeToUtc(w.scheduled_date, "07:00", profile.timezone).toISOString(), local_date: w.scheduled_date, note: `Fuel Run: ${w.title}`.slice(0, 500) })
        .select("id")
        .single();
      if (created) await supabase.from("scheduled_workouts").update({ exercise_entry_id: created.id }).eq("id", w.id);
    }
  }
}

// ---------------------------------------------------------------------------------------- imported activity matching

export interface MatchSuggestion {
  activity: { id: string; local_date: string; distance_km: number | null; duration_min: number | null; source: string };
  workout: { id: string; title: string; scheduled_date: string; planned_distance_km: number | null };
}

/**
 * Link running activities imported into Fuel (Garmin, Apple Health, Strava) to
 * scheduled workouts. High-confidence matches are linked automatically (the
 * user is then asked for feedback); uncertain ones are returned for
 * confirmation. Imports are never duplicated: one result per activity.
 */
export async function syncImports(supabase: SupabaseClient, profile: Profile, planId: string | null): Promise<MatchSuggestion[]> {
  const today = todayIn(profile.timezone);
  const from = addDaysIso(today, -10);
  const [{ data: acts }, { data: results }, { data: dismissed }] = await Promise.all([
    supabase.from("exercise_entries").select("id, activity, local_date, logged_at, distance_km, duration_min, calories, source, excluded, status, retain_until, source_meta").eq("activity", "running").eq("status", "completed").neq("source", "manual").neq("source", "strava").eq("excluded", false).gte("local_date", from),
    supabase.from("workout_results").select("activity_id, workout_id").gte("local_date", addDaysIso(from, -2)),
    supabase.from("runner_profiles").select("onboarding").maybeSingle(),
  ]);
  const usedActs = new Set((results ?? []).map((r) => r.activity_id).filter(Boolean));
  const usedWorkouts = new Set((results ?? []).map((r) => r.workout_id).filter(Boolean));
  const ignored = new Set(((dismissed?.onboarding as { ignoredActivities?: string[] })?.ignoredActivities ?? []) as string[]);
  const fresh = (acts ?? []).filter((a) => !usedActs.has(a.id) && !ignored.has(a.id)).map((a) => ({ ...a, distance_km: n(a.distance_km), duration_min: n(a.duration_min) }));
  if (!fresh.length || !planId) return [];
  const { data: ws } = await supabase.from("scheduled_workouts").select("id, scheduled_date, kind, title, status, planned_distance_km, planned_duration_min").eq("plan_id", planId).gte("scheduled_date", addDaysIso(from, -1)).lte("scheduled_date", today).in("status", ["scheduled", "missed"]).in("kind", ["run", "race"]);
  const open = (ws ?? []).filter((w) => !usedWorkouts.has(w.id)).map((w) => ({ ...w, planned_distance_km: n(w.planned_distance_km), planned_duration_min: n(w.planned_duration_min) }));
  const pairs = pairActivities(open, fresh);
  const suggestions: MatchSuggestion[] = [];
  for (const p of pairs) {
    const a = fresh.find((x) => x.id === p.activity.id)!;
    const w = open.find((x) => x.id === p.workout.id)!;
    if (p.confidence === "high") await createResultFromActivity(supabase, profile, a, w.id).catch(() => undefined);
    else suggestions.push({ activity: { id: a.id, local_date: a.local_date, distance_km: a.distance_km, duration_min: a.duration_min, source: a.source }, workout: { id: w.id, title: w.title, scheduled_date: w.scheduled_date, planned_distance_km: w.planned_distance_km } });
  }
  return suggestions;
}

/** One result per imported activity (idempotent through the unique activity_id index). */
export async function createResultFromActivity(supabase: SupabaseClient, profile: Profile, a: { id: string; local_date: string; logged_at?: string | null; distance_km: number | null; duration_min: number | null; calories?: number | null; source: string; retain_until?: string | null }, workoutId: string | null) {
  if (a.source === "strava") return null; // Strava data stays out of Fuel Run (API Policy §5.3)
  const moving = a.duration_min ? a.duration_min * 60 : null;
  let completion: string = "unplanned";
  if (workoutId) {
    const { data: w } = await supabase.from("scheduled_workouts").select("planned_distance_km, kind").eq("id", workoutId).maybeSingle();
    const planned = n(w?.planned_distance_km);
    completion = w?.kind === "race" ? "race" : planned && a.distance_km ? (a.distance_km < planned * 0.75 ? "partial" : Math.abs(a.distance_km - planned) / planned > 0.15 ? "modified" : "as_planned") : "as_planned";
  }
  const { data: res, error } = await supabase
    .from("workout_results")
    .insert({ user_id: profile.id, workout_id: workoutId, activity_id: a.id, local_date: a.local_date, started_at: a.logged_at ?? null, activity_type: "running", completion, distance_km: a.distance_km, moving_s: moving, avg_pace_s_per_km: a.distance_km && moving ? Math.round((moving / a.distance_km) * 100) / 100 : null, calories: n(a.calories), source: ["garmin", "apple_health", "strava"].includes(a.source) ? a.source : "manual", provenance: { distance_km: "imported", moving_s: "imported", avg_pace_s_per_km: "calculated" }, retain_until: a.retain_until ?? null })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") return null;
    throw error;
  }
  if (workoutId) await supabase.from("scheduled_workouts").update({ status: completion === "partial" ? "partial" : "completed" }).eq("id", workoutId).in("status", ["scheduled", "missed"]);
  return res?.id ?? null;
}

// ---------------------------------------------------------------------------------------- AI quota

/** Per-user daily cap for Fuel Run AI requests (on top of the platform budget safeguards). */
export async function checkRunAiQuota(userId: string, perDay: number) {
  const { createAdminClient } = await import("../supabase/server");
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count } = await createAdminClient().from("ai_usage_logs").select("id", { count: "exact", head: true }).eq("user_id", userId).like("feature", "run_%").gte("created_at", since);
  if ((count ?? 0) >= perDay) throw new HttpError(429, "run_ai_daily", "You've reached today's limit for Fuel Run AI requests. Everything else keeps working.");
}
