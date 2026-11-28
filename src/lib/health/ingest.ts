import "server-only";
import { z } from "zod";
import { addDaysIso, localDateOf, todayIn } from "../dates";
import { ACTIVITIES, estimateWorkout, type Activity } from "../activity/exercise";
import { bodyWeightForEstimates } from "../activity/server";
import { createAdminClient } from "../supabase/server";

/**
 * Single ingest path for imported activity (Garmin and Apple Health both
 * normalize into this). Writes use the service role but ONLY for the user
 * resolved server-side from a credential/session — never from the payload.
 */
export type Provider = "apple_health" | "garmin";

const num = z.preprocess((v) => {
  if (v === "" || v === null || v === undefined) return null;
  if (typeof v === "string") {
    const n = Number(v.replace(/,/g, "").trim());
    return Number.isFinite(n) ? n : NaN;
  }
  return v;
}, z.number().finite().nullable());

export const dayRowSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  active_kcal: num.optional(),
  resting_kcal: num.optional(),
  total_kcal: num.optional(),
  steps: num.optional(),
  exercise_min: num.optional(),
  distance_km: num.optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
export type DayRow = z.infer<typeof dayRowSchema>;

export interface WeightRow {
  external_id: string;
  measured_at: string;
  weight_kg: number;
}

export interface WorkoutRow {
  external_id: string;
  /** Local calendar date reported by the source (preferred over converting the UTC start). */
  local_date?: string;
  activity: string;
  started_at: string;
  duration_min: number | null;
  distance_km: number | null;
  calories: number | null;
}

const bounded = (v: number | null | undefined, max: number) => (v === null || v === undefined || Number.isNaN(v) || v < 0 || v > max ? null : v);

export async function ingest(args: {
  userId: string;
  provider: Provider;
  integrationId: string;
  timezone: string;
  snapshotAt: Date;
  days: DayRow[];
  weights?: WeightRow[];
  workouts?: WorkoutRow[];
}) {
  const admin = createAdminClient();
  const today = todayIn(args.timezone);
  const minDate = addDaysIso(today, -120);
  const maxDate = addDaysIso(today, 1);
  let records = 0;
  const results: Record<string, string> = {};

  for (const d of args.days) {
    if (d.date < minDate || d.date > maxDate) continue;
    const row = {
      local_date: d.date,
      timezone: args.timezone,
      active_kcal: bounded(d.active_kcal, 20000),
      resting_kcal: bounded(d.resting_kcal, 10000),
      total_kcal: bounded(d.total_kcal, 30000),
      steps: bounded(d.steps, 300000) === null ? null : Math.round(d.steps!),
      exercise_min: bounded(d.exercise_min, 1440),
      distance_km: bounded(d.distance_km, 1000),
      metadata: d.metadata ?? {},
      snapshot_at: args.snapshotAt.toISOString(),
    };
    if (row.active_kcal === null && row.steps === null && row.resting_kcal === null) continue;
    const { data, error } = await admin.rpc("upsert_daily_activity", { p_user: args.userId, p_source: args.provider, p_row: row });
    if (error) throw error;
    results[d.date] = String(data);
    records++;
  }

  for (const w of args.weights ?? []) {
    if (!(w.weight_kg > 20 && w.weight_kg < 400)) continue;
    const local = localDateOf(w.measured_at, args.timezone);
    if (local < addDaysIso(today, -400)) continue;
    // Stable source id prevents duplicates; manual corrections/exclusions are never overwritten.
    const { data: existing } = await admin.from("weight_entries").select("id, excluded").eq("user_id", args.userId).eq("source", args.provider).eq("external_id", w.external_id).maybeSingle();
    if (existing) continue;
    // Likely duplicate of a manual weigh-in the same day with the same value → skip.
    const { data: manual } = await admin.from("weight_entries").select("weight_kg").eq("user_id", args.userId).eq("local_date", local).eq("source", "manual");
    if ((manual ?? []).some((m) => Math.abs(Number(m.weight_kg) - w.weight_kg) < 0.15)) continue;
    await admin.from("weight_entries").insert({ user_id: args.userId, weight_kg: w.weight_kg, measured_at: w.measured_at, local_date: local, timezone: args.timezone, source: args.provider, external_id: w.external_id, note: null });
    records++;
  }

  let bodyWeight: Awaited<ReturnType<typeof bodyWeightForEstimates>> | null = null;
  for (const wo of args.workouts ?? []) {
    const local = wo.local_date && /^\d{4}-\d{2}-\d{2}$/.test(wo.local_date) ? wo.local_date : localDateOf(wo.started_at, args.timezone);
    if (local < minDate || local > maxDate) continue;
    const { data: existing } = await admin.from("exercise_entries").select("id, calories, calories_source, duration_min, distance_km").eq("user_id", args.userId).eq("source", args.provider).eq("external_id", wo.external_id).maybeSingle();

    // No calories from the source → deterministic Fuel estimate (net), clearly labelled.
    let calories = bounded(wo.calories, 10000);
    let caloriesSource: "imported" | "estimate" = "imported";
    let estimate: Record<string, unknown> | null = null;
    if (calories === null) {
      bodyWeight ??= await bodyWeightForEstimates(admin, args.userId);
      const est = estimateWorkout({ activity: (ACTIVITIES as readonly string[]).includes(wo.activity) ? (wo.activity as Activity) : "other", weightKg: bodyWeight.kg, durationMin: wo.duration_min, distanceKm: wo.distance_km, intensity: null });
      if (est) {
        calories = est.kcal;
        caloriesSource = "estimate";
        estimate = { ...est, bodyWeightSource: bodyWeight.source, bodyWeightDate: bodyWeight.date };
      }
    }
    const payload: Record<string, unknown> = {
      user_id: args.userId,
      activity: wo.activity,
      status: "completed",
      duration_min: wo.duration_min,
      distance_km: wo.distance_km,
      calories,
      calories_source: caloriesSource,
      estimate,
      logged_at: wo.started_at,
      local_date: local,
      source: args.provider,
      external_id: wo.external_id,
      completed_at: wo.started_at,
      updated_at: new Date().toISOString(),
    };
    if (existing) {
      // Corrections from the source are applied, but a metric missing this time never wipes a known value.
      // User overrides/exclusions live in separate columns and are never touched here.
      for (const k of ["duration_min", "distance_km"] as const) if (payload[k] === null) delete payload[k];
      if (caloriesSource !== "imported" && existing.calories !== null && existing.calories_source === "imported") {
        delete payload.calories;
        delete payload.calories_source;
        delete payload.estimate;
      }
      await admin.from("exercise_entries").update(payload).eq("id", existing.id);
    } else {
      const { data: ins } = await admin.from("exercise_entries").insert(payload).select("id").single();
      if (ins) await autoMatchPlanned(args.userId, ins.id, { ...wo, local_date: local });
    }
    records++;
  }

  const now = new Date().toISOString();
  await admin.from("health_integrations").update({ status: "connected", last_success_at: now, last_attempt_at: now, last_error: null, updated_at: now }).eq("id", args.integrationId);
  await admin.from("health_sync_logs").insert({ user_id: args.userId, integration_id: args.integrationId, provider: args.provider, status: "success", records });
  await ensurePrimarySource(args.userId, args.provider, today);
  return { records, results };
}

/** Link a manual planned/completed workout to an imported one so it isn't counted twice. */
async function autoMatchPlanned(userId: string, importedId: string, wo: WorkoutRow & { local_date: string }) {
  const { matchWorkout } = await import("../activity/adjust");
  const admin = createAdminClient();
  const { data: manual } = await admin
    .from("exercise_entries")
    .select("id, activity, local_date, logged_at, duration_min, distance_km")
    .eq("user_id", userId)
    .eq("source", "manual")
    .eq("local_date", wo.local_date)
    .is("matched_entry_id", null)
    .neq("status", "cancelled");
  for (const m of manual ?? []) {
    const r = matchWorkout(
      { activity: m.activity, local_date: m.local_date, logged_at: m.logged_at, duration_min: m.duration_min === null ? null : Number(m.duration_min), distance_km: m.distance_km === null ? null : Number(m.distance_km) },
      { activity: wo.activity, local_date: wo.local_date, logged_at: wo.started_at, duration_min: wo.duration_min, distance_km: wo.distance_km },
    );
    if (r === "match") {
      await admin.from("exercise_entries").update({ matched_entry_id: importedId, status: "completed", completed_at: wo.started_at }).eq("id", m.id);
      return;
    }
  }
}

/** The first connected integration becomes the primary source (unless the user already chose one). */
async function ensurePrimarySource(userId: string, provider: Provider, today: string) {
  const admin = createAdminClient();
  const { data: versions } = await admin.from("activity_settings").select("*").eq("user_id", userId).order("effective_from", { ascending: false }).limit(1);
  const cur = versions?.[0];
  if (cur && cur.primary_source !== "manual") return;
  const base = cur ? { ...cur } : {};
  delete (base as Record<string, unknown>).id;
  delete (base as Record<string, unknown>).created_at;
  await admin.from("activity_settings").upsert({ ...base, user_id: userId, effective_from: today, primary_source: provider }, { onConflict: "user_id,effective_from" });
}

export async function logSyncError(userId: string, integrationId: string | null, provider: Provider, message: string) {
  const admin = createAdminClient();
  const now = new Date().toISOString();
  if (integrationId) await admin.from("health_integrations").update({ last_attempt_at: now, last_error: message.slice(0, 200), updated_at: now }).eq("id", integrationId);
  await admin.from("health_sync_logs").insert({ user_id: userId, integration_id: integrationId, provider, status: "error", error: message.slice(0, 200) });
}
