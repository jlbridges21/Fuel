import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Profile } from "../api";
import { computeAdjustment, normalizeSettings, settingsForDate, stravaExpiredOnOrBefore, type ActivitySettings, type Adjustment, type ImportedDay, type WorkoutForAdjust } from "../activity/adjust";
import { stravaEnv } from "../env";
import type { TrainingDay } from "../nutrition/fueling";
import { trainingDays } from "../training/server";
import { addDaysIso, dateRange, todayIn } from "../dates";
import { assessWeightTrend, scoreDay, type DayScore } from "../health-score";
import { dayAchievement, type Achievement } from "../nutrition/achievement";
import { targetsForDate, type GoalRow } from "../nutrition/goals";
import { smoothWeights, trendSlope } from "../nutrition/trends";
import { normalizeGoals } from "../progress";

export interface ActivityContext {
  goals: GoalRow[];
  settings: ActivitySettings[];
  imported: Array<ImportedDay & { resting_kcal: number | null; distance_km: number | null }>;
  workouts: Array<WorkoutForAdjust & { local_date: string; activity: string; duration_min: number | null; distance_km: number | null; logged_at: string }>;
  plans: Map<string, { plan: "rest" | "workout" | "unsure" | null; dismissed: boolean; override_kcal: number | null }>;
  /** Body-weight history (ascending) for resting-energy corrections. */
  weights: Array<{ date: string; kg: number }>;
  startWeightKg: number | null;
  /** Latest date whose Strava data has passed Strava's retention limit. */
  stravaExpiredOnOrBefore: string;
  /** Training per date (for training-aware macros), when loaded with a profile. */
  training?: Map<string, TrainingDay>;
}

/** Most recent body weight on or before a date (else the earliest known, else onboarding weight). */
export function bodyKgOn(ctx: Pick<ActivityContext, "weights" | "startWeightKg">, date: string): number | null {
  let kg: number | null = null;
  for (const w of ctx.weights) {
    if (w.date <= date) kg = w.kg;
    else break;
  }
  return kg ?? ctx.weights[0]?.kg ?? ctx.startWeightKg;
}

export const WORKOUT_SELECT = "id, status, calories, calories_source, source, external_id, source_meta, matched_entry_id, override_kcal, excluded, local_date, logged_at, activity, duration_min, distance_km";

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/**
 * The same context with every Strava-derived input removed. Strava's API
 * agreement (§5.3, §5.10) forbids using Strava data — or anything derived from
 * it — with AI, so every AI feature must build its inputs from this view:
 * Strava workouts, manual entries reconciled against them, and a Strava primary
 * source (treated as workout-based tracking) are all left out.
 */
export function withoutStrava(ctx: ActivityContext): ActivityContext {
  const stravaIds = new Set(ctx.workouts.filter((w) => w.source === "strava").map((w) => w.id));
  return {
    ...ctx,
    workouts: ctx.workouts.filter((w) => w.source !== "strava" && !(w.matched_entry_id && stravaIds.has(w.matched_entry_id))),
    imported: ctx.imported.filter((r) => r.source !== "strava"),
    settings: ctx.settings.map((s) => (s.primary_source === "strava" ? { ...s, primary_source: "manual" as const, mode: s.mode === "wearable" ? ("manual" as const) : s.mode } : s)),
  };
}

export async function loadActivityContext(
  supabase: SupabaseClient,
  start: string,
  end: string,
  opts: { excludeStrava?: boolean; profile?: Pick<Profile, "preferences" | "units"> } = {},
): Promise<ActivityContext> {
  const [goals, settings, imported, workouts, plans, weights, hp] = await Promise.all([
    supabase.from("nutrition_goals").select("*").order("effective_from"),
    supabase.from("activity_settings").select("*").order("effective_from"),
    supabase.from("daily_activity").select("source, local_date, active_kcal, resting_kcal, steps, exercise_min, distance_km, synced_at").gte("local_date", start).lte("local_date", end),
    supabase.from("exercise_entries").select(WORKOUT_SELECT).gte("local_date", start).lte("local_date", end).order("logged_at"),
    supabase.from("daily_activity_plans").select("local_date, plan, dismissed, override_kcal").gte("local_date", start).lte("local_date", end),
    supabase.from("weight_entries").select("local_date, weight_kg").eq("excluded", false).lte("local_date", end).order("local_date").limit(2000),
    supabase.from("user_health_profiles").select("starting_weight_kg").maybeSingle(),
  ]);
  const ctx: ActivityContext = {
    goals: normalizeGoals(goals.data ?? []),
    settings: (settings.data ?? []).map((s) => normalizeSettings(s as ActivitySettings)),
    imported: (imported.data ?? []).map((r) => ({ ...r, active_kcal: n(r.active_kcal), resting_kcal: n(r.resting_kcal), steps: n(r.steps), exercise_min: n(r.exercise_min), distance_km: n(r.distance_km) })),
    workouts: (workouts.data ?? []).map((w) => ({ ...w, calories: n(w.calories), override_kcal: n(w.override_kcal), duration_min: n(w.duration_min), distance_km: n(w.distance_km) })),
    plans: new Map((plans.data ?? []).map((p) => [p.local_date, { plan: p.plan, dismissed: p.dismissed, override_kcal: n(p.override_kcal) }])),
    weights: (weights.data ?? []).map((w) => ({ date: w.local_date, kg: Number(w.weight_kg) })),
    startWeightKg: n(hp.data?.starting_weight_kg),
    stravaExpiredOnOrBefore: stravaExpiredOnOrBefore(new Date(), stravaEnv.retentionDays),
  };
  const out = opts.excludeStrava ? withoutStrava(ctx) : ctx;
  // Training-aware macros. Built from the (possibly Strava-free) workouts, so AI
  // contexts never see shifts derived from Strava data. Needs tomorrow's plans too.
  if (opts.profile) {
    const { data: next } = await supabase.from("exercise_entries").select(WORKOUT_SELECT).eq("local_date", addDaysIso(end, 1));
    const tomorrowRows = (next ?? []).map((w) => ({ ...w, distance_km: n(w.distance_km), duration_min: n(w.duration_min) })) as typeof out.workouts;
    const pool = opts.excludeStrava ? [...out.workouts, ...tomorrowRows.filter((w) => w.source !== "strava")] : [...out.workouts, ...tomorrowRows];
    out.training = await trainingDays(supabase, opts.profile, start, end, pool).catch(() => new Map());
  }
  return out;
}

/** Adjustment for a date using that date's goal + settings versions (never today's settings retroactively). */
export function adjustmentFor(ctx: ActivityContext, date: string): Adjustment | null {
  const t = targetsForDate(ctx.goals, date);
  if (!t) return null;
  const s = settingsForDate(ctx.settings, date);
  const imported = ctx.imported.find((r) => r.local_date === date && r.source === s.primary_source) ?? null;
  const workouts = ctx.workouts.filter((w) => w.local_date === date);
  return computeAdjustment({ targets: t, settings: s, date, imported, workouts, bodyKg: bodyKgOn(ctx, date), dayOverride: ctx.plans.get(date)?.override_kcal ?? null, stravaExpiredOnOrBefore: ctx.stravaExpiredOnOrBefore, training: ctx.training ? { today: ctx.training.get(date) ?? null, tomorrow: ctx.training.get(addDaysIso(date, 1)) ?? null } : null });
}

interface Totals {
  calories: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  fiber_g: number | null;
  sat_fat_g: number | null;
  sodium_mg: number | null;
  entries: number;
  unknownSecondary: number;
}

/** Deterministic per-day Health Scores for a date range. */
export async function scoreRange(supabase: SupabaseClient, profile: Profile, start: string, end: string, health?: { goal: string | null }, opts: { excludeStrava?: boolean } = {}) {
  const today = todayIn(profile.timezone);
  const ctx = await loadActivityContext(supabase, start, end, { ...opts, profile });
  const [totals, water, status, weights, waterHist] = await Promise.all([
    supabase.from("food_entry_totals").select("local_date, calories, protein_g, carbs_g, fat_g, fiber_g, sat_fat_g, sodium_mg, unknown_secondary").gte("local_date", start).lte("local_date", end).limit(20000),
    supabase.from("water_entries").select("local_date, amount_ml").gte("local_date", start).lte("local_date", end),
    supabase.from("daily_log_status").select("local_date, completed").gte("local_date", start).lte("local_date", end),
    supabase.from("weight_entries").select("local_date, weight_kg, excluded").lte("local_date", end).order("measured_at"),
    supabase.from("water_entries").select("local_date").gte("local_date", addDaysIso(start, -14)).lte("local_date", end),
  ]);
  const byDay = new Map<string, Totals>();
  const add = (a: number | null, b: unknown) => (b === null || b === undefined ? a : (a ?? 0) + Number(b));
  for (const r of totals.data ?? []) {
    const t = byDay.get(r.local_date) ?? { calories: null, protein_g: null, carbs_g: null, fat_g: null, fiber_g: null, sat_fat_g: null, sodium_mg: null, entries: 0, unknownSecondary: 0 };
    t.calories = add(t.calories, r.calories);
    t.protein_g = add(t.protein_g, r.protein_g);
    t.carbs_g = add(t.carbs_g, r.carbs_g);
    t.fat_g = add(t.fat_g, r.fat_g);
    t.fiber_g = add(t.fiber_g, r.fiber_g);
    t.sat_fat_g = add(t.sat_fat_g, r.sat_fat_g);
    t.sodium_mg = add(t.sodium_mg, r.sodium_mg);
    t.entries++;
    t.unknownSecondary += Number(r.unknown_secondary ?? 0);
    byDay.set(r.local_date, t);
  }
  const waterBy = new Map<string, number>();
  for (const w of water.data ?? []) waterBy.set(w.local_date, (waterBy.get(w.local_date) ?? 0) + Number(w.amount_ml));
  const waterDays = [...new Set((waterHist.data ?? []).map((w) => w.local_date))].sort();
  const done = new Set((status.data ?? []).filter((s) => s.completed).map((s) => s.local_date));
  const wts = (weights.data ?? []).filter((w) => !w.excluded).map((w) => ({ date: w.local_date, weight_kg: Number(w.weight_kg) }));

  const days: Array<DayScore & { adjustment: Adjustment | null; achievement: Achievement }> = [];
  for (const date of dateRange(start, end)) {
    const t = byDay.get(date);
    const base = targetsForDate(ctx.goals, date);
    const adj = adjustmentFor(ctx, date);
    const logged = Boolean(t && t.entries > 0);
    const dayStatus = !logged ? (date === today ? "in_progress" : "not_logged") : date === today && !done.has(date) ? "in_progress" : "complete";
    const windowW = wts.filter((w) => w.date <= date && w.date >= addDaysIso(date, -28));
    const sm = smoothWeights(windowW);
    const slope = sm.length >= 6 ? trendSlope(sm, 28) : null;
    const plan = ctx.plans.get(date)?.plan ?? null;
    const wos = ctx.workouts.filter((w) => w.local_date === date && w.status !== "cancelled" && !w.excluded && !w.matched_entry_id);
    const score = scoreDay({
      date,
      goal: health?.goal ?? null,
      status: dayStatus === "in_progress" && !logged ? "in_progress" : (dayStatus as DayScore["status"]),
      totals: {
        calories: t?.calories ?? null,
        protein_g: t?.protein_g ?? null,
        carbs_g: t?.carbs_g ?? null,
        fat_g: t?.fat_g ?? null,
        fiber_g: t?.fiber_g ?? null,
        sat_fat_g: t?.sat_fat_g ?? null,
        sodium_mg: t?.sodium_mg ?? null,
        fiberKnown: Boolean(t && t.fiber_g !== null),
      },
      targets: base
        ? {
            calories: adj?.adjusted.calories ?? base.calories,
            protein_g: base.protein_g,
            carbs_g: adj?.adjusted.carbs_g ?? base.carbs_g,
            fat_g: adj?.adjusted.fat_g ?? base.fat_g,
            fiber_g: base.fiber_g,
            water_ml: base.water_ml,
            sat_fat_max_g: base.sat_fat_max_g ? Number(base.sat_fat_max_g) : null,
            sodium_max_mg: base.sodium_max_mg ? Number(base.sodium_max_mg) : null,
          }
        : null,
      water_ml: waterBy.get(date) ?? 0,
      tracksWater: waterDays.some((d) => d >= addDaysIso(date, -14) && d <= date),
      plan,
      workoutsPlanned: wos.filter((w) => w.status === "planned").length,
      workoutsCompleted: wos.filter((w) => w.status === "completed").length,
      weight: assessWeightTrend(health?.goal ?? null, slope === null ? null : slope * 7, slope !== null && sm.length >= 6),
      activityExpired: adj?.expired,
    });
    const achievement = dayAchievement({ date, today, goal: health?.goal, consumed: t?.calories ?? null, entries: t?.entries ?? 0, target: adj?.adjusted.calories ?? base?.calories ?? null, markedComplete: done.has(date), activityExpired: adj?.expired });
    days.push({ ...score, adjustment: adj, achievement });
  }
  return { days, ctx };
}

/** Calendar achievement per date (lightweight: calories only). Future dates are omitted. */
export async function achievementRange(supabase: SupabaseClient, profile: Profile, start: string, end: string): Promise<Record<string, Achievement>> {
  const today = todayIn(profile.timezone);
  const last = end > today ? today : end;
  if (start > last) return {};
  const [ctx, totals, status, health] = await Promise.all([
    loadActivityContext(supabase, start, last, { profile }),
    supabase.from("food_entry_totals").select("local_date, calories").gte("local_date", start).lte("local_date", last).limit(10000),
    supabase.from("daily_log_status").select("local_date, completed").gte("local_date", start).lte("local_date", last),
    supabase.from("user_health_profiles").select("goal").maybeSingle(),
  ]);
  const cal = new Map<string, { kcal: number; n: number }>();
  for (const r of totals.data ?? []) {
    const c = cal.get(r.local_date) ?? { kcal: 0, n: 0 };
    c.kcal += Number(r.calories ?? 0);
    c.n++;
    cal.set(r.local_date, c);
  }
  const done = new Set((status.data ?? []).filter((s) => s.completed).map((s) => s.local_date));
  const out: Record<string, Achievement> = {};
  for (const date of dateRange(start, last)) {
    const base = targetsForDate(ctx.goals, date);
    const adj = adjustmentFor(ctx, date);
    out[date] = dayAchievement({ date, today, goal: health.data?.goal, consumed: cal.get(date)?.kcal ?? null, entries: cal.get(date)?.n ?? 0, target: adj?.adjusted.calories ?? base?.calories ?? null, markedComplete: done.has(date), activityExpired: adj?.expired });
  }
  return out;
}
