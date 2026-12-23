import "server-only";
import { z } from "zod";
import { HttpError, type Profile } from "../api";
import { ACTIVITIES } from "../activity/exercise";
import { createAdminClient } from "../supabase/server";
import { dayRowSchema, ingest } from "./ingest";

/**
 * Apple Health, read by the iPhone app itself (HealthKit) instead of a Shortcut.
 * The phone sends only what changed since last time, including deletions.
 */
export const nativeSyncSchema = z.object({
  /** The person just turned this on; also what brings back a connection they removed. */
  connect: z.boolean().default(false),
  timezone: z.string().max(64),
  snapshot_at: z.iso.datetime({ offset: true }),
  days: z.array(dayRowSchema).max(130).default([]),
  weights: z.array(z.object({ id: z.uuid(), at: z.iso.datetime({ offset: true }), kg: z.number().positive().max(1000) })).max(500).default([]),
  workouts: z
    .array(
      z.object({
        id: z.uuid(),
        activity: z.enum(ACTIVITIES),
        start: z.iso.datetime({ offset: true }),
        duration_min: z.number().positive().max(1440).nullable(),
        distance_km: z.number().min(0).max(1000).nullable(),
        active_kcal: z.number().min(0).max(10000).nullable(),
        /** Bundle id of the app that recorded it. */
        from: z.string().max(200).nullable().optional(),
      }),
    )
    .max(500)
    .default([]),
  deleted: z.array(z.uuid()).max(1000).default([]),
});
export type NativeSync = z.infer<typeof nativeSyncSchema>;

/** Strava's rules keep its data out of AI, so its workouts only ever come in through the Strava connection, which enforces that. */
export const isStravaApp = (bundle: string | null | undefined) => /^com\.strava\./i.test(bundle ?? "");

export async function nativeSync(profile: Profile, b: NativeSync) {
  const admin = createAdminClient();
  const { data: current } = await admin.from("health_integrations").select("id, method, status").eq("user_id", profile.id).eq("provider", "apple_health").maybeSingle();
  if (!b.connect && (!current || current.method !== "native" || current.status === "disconnected")) throw new HttpError(409, "disconnected", "Apple Health is turned off for this account.");

  let integrationId = current?.id as string | undefined;
  const firstTime = !current || current.method !== "native" || current.status === "disconnected";
  if (firstTime) {
    const { data, error } = await admin
      .from("health_integrations")
      .upsert({ user_id: profile.id, provider: "apple_health", method: "native", status: "connected", last_error: null, updated_at: new Date().toISOString() }, { onConflict: "user_id,provider" })
      .select("id")
      .single();
    if (error) throw error;
    integrationId = data.id as string;
    // The Shortcut would send the same numbers a second time.
    await admin.from("health_sync_credentials").update({ revoked_at: new Date().toISOString() }).eq("user_id", profile.id).eq("integration_id", integrationId).is("revoked_at", null);
  }

  const workouts = b.workouts.filter((w) => !isStravaApp(w.from));
  await adoptShortcutRows(profile.id, b.weights, workouts);
  const res = await ingest({
    userId: profile.id,
    provider: "apple_health",
    integrationId: integrationId!,
    timezone: b.timezone,
    snapshotAt: new Date(Math.min(Date.now(), new Date(b.snapshot_at).getTime())),
    days: b.days,
    weights: b.weights.map((w) => ({ external_id: w.id, measured_at: w.at, weight_kg: w.kg })),
    workouts: workouts.map((w) => ({ external_id: w.id, activity: w.activity, started_at: w.start, duration_min: w.duration_min, distance_km: w.distance_km, calories: w.active_kcal, meta: w.from ? { app: w.from } : null })),
    // Only the first time: after that the choice of main source belongs to the person.
    choosePrimary: firstTime,
  });

  // Deleted in Apple Health, so deleted here. Only rows that came from there can match.
  let removed = 0;
  for (let i = 0; i < b.deleted.length; i += 100) {
    const ids = b.deleted.slice(i, i + 100);
    for (const table of ["weight_entries", "exercise_entries"] as const) {
      const { data } = await admin.from(table).delete().eq("user_id", profile.id).eq("source", "apple_health").in("external_id", ids).select("id");
      removed += data?.length ?? 0;
      // Not something the person deleted here, so there is nothing to undo.
      if (table === "weight_entries" && data?.length) await admin.from("deleted_items").delete().eq("user_id", profile.id).in("id", data.map((r) => r.id));
    }
  }
  return { records: res.records, removed, connected: firstTime };
}

/**
 * People moving over from the Shortcut already have some of these weigh-ins and
 * workouts under the Shortcut's made-up ids. Give those rows their real Health
 * id, so the import below recognizes them instead of adding them again.
 */
async function adoptShortcutRows(userId: string, weights: NativeSync["weights"], workouts: NativeSync["workouts"]) {
  if (!weights.length && !workouts.length) return;
  const admin = createAdminClient();
  const [{ data: oldWeights }, { data: oldWorkouts }] = await Promise.all([
    admin.from("weight_entries").select("id, external_id, weight_kg, measured_at").eq("user_id", userId).eq("source", "apple_health").like("external_id", "ah-%"),
    admin.from("exercise_entries").select("id, external_id, activity, logged_at, duration_min").eq("user_id", userId).eq("source", "apple_health").like("external_id", "ah-%"),
  ]);
  const left = [...(oldWeights ?? [])];
  for (const o of left) {
    // The Shortcut stamped a weigh-in with the time it ran, which can be up to a day after the real one.
    const match = weights
      .filter((w) => Math.abs(w.kg - Number(o.weight_kg)) < 0.1 && Math.abs(new Date(o.measured_at).getTime() - new Date(w.at).getTime()) < 36 * 3_600_000)
      .sort((a, b) => Math.abs(new Date(o.measured_at).getTime() - new Date(a.at).getTime()) - Math.abs(new Date(o.measured_at).getTime() - new Date(b.at).getTime()))[0];
    if (!match) continue;
    const { error } = await admin.from("weight_entries").update({ external_id: match.id }).eq("id", o.id);
    // Another copy already took this id: the same weigh-in was sent on several days.
    if (error?.code === "23505") {
      await admin.from("weight_entries").delete().eq("id", o.id);
      await admin.from("deleted_items").delete().eq("id", o.id);
    }
  }
  const taken = new Set<string>();
  for (const o of oldWorkouts ?? []) {
    const match = workouts.find((w) => !taken.has(w.id) && Math.abs(new Date(w.start).getTime() - new Date(o.logged_at).getTime()) < 2 * 60_000 && (!o.duration_min || !w.duration_min || Math.abs(Number(o.duration_min) - w.duration_min) / w.duration_min < 0.25));
    if (!match) continue;
    taken.add(match.id);
    await admin.from("exercise_entries").update({ external_id: match.id }).eq("id", o.id);
  }
}

export interface HealthExportItem {
  kind: "meal" | "water" | "weight";
  id: string;
  deleted: boolean;
  at?: string;
  name?: string;
  values?: Record<string, number>;
  changed_at: string;
}

const NUTRIENTS = ["calories", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "sat_fat_g", "sodium_mg", "cholesterol_mg"] as const;

/**
 * What the app should write to (or remove from) Apple Health: everything logged,
 * edited or deleted in Point & Eat after `since`, wherever that happened. Only
 * the person's own entries: nothing that came from Health, Garmin or Strava.
 */
export async function healthExport(userId: string, since: string, limit = 200): Promise<{ items: HealthExportItem[]; cursor: string; more: boolean }> {
  const admin = createAdminClient();
  const [meals, water, weight, gone] = await Promise.all([
    admin.from("food_entries").select("id, name, logged_at, updated_at, deleted_at").eq("user_id", userId).gt("updated_at", since).order("updated_at").limit(limit),
    admin.from("water_entries").select("id, amount_ml, logged_at, updated_at").eq("user_id", userId).gt("updated_at", since).order("updated_at").limit(limit),
    admin.from("weight_entries").select("id, weight_kg, measured_at, updated_at, excluded").eq("user_id", userId).eq("source", "manual").gt("updated_at", since).order("updated_at").limit(limit),
    admin.from("deleted_items").select("id, kind, data, deleted_at").eq("user_id", userId).in("kind", ["water", "weight"]).gt("deleted_at", since).order("deleted_at").limit(limit),
  ]);
  for (const r of [meals, water, weight, gone]) if (r.error) throw r.error;
  const live = (meals.data ?? []).filter((m) => !m.deleted_at).map((m) => m.id as string);
  const totals = new Map<string, Record<string, unknown>>();
  if (live.length) {
    const { data, error } = await admin.from("food_entry_totals").select(`entry_id, ${NUTRIENTS.join(", ")}`).in("entry_id", live);
    if (error) throw error;
    for (const t of (data ?? []) as unknown as Array<Record<string, unknown>>) totals.set(String(t.entry_id), t);
  }
  const all: HealthExportItem[] = [
    ...(meals.data ?? []).map((m): HealthExportItem => {
      const t = totals.get(m.id);
      const values: Record<string, number> = {};
      // Unknown stays out: writing 0 would claim the food had none.
      for (const k of NUTRIENTS) if (t?.[k] !== null && t?.[k] !== undefined) values[k] = Math.round(Number(t[k]) * 10) / 10;
      return { kind: "meal", id: m.id, deleted: Boolean(m.deleted_at), at: m.logged_at, name: m.name, values, changed_at: m.updated_at };
    }),
    ...(water.data ?? []).map((w): HealthExportItem => ({ kind: "water", id: w.id, deleted: false, at: w.logged_at, values: { ml: Number(w.amount_ml) }, changed_at: w.updated_at })),
    ...(weight.data ?? []).map((w): HealthExportItem => ({ kind: "weight", id: w.id, deleted: Boolean(w.excluded), at: w.measured_at, values: { kg: Number(w.weight_kg) }, changed_at: w.updated_at })),
    ...(gone.data ?? []).filter((d) => d.kind === "water" || (d.data as { source?: string }).source === "manual").map((d): HealthExportItem => ({ kind: d.kind as "water" | "weight", id: d.id, deleted: true, changed_at: d.deleted_at })),
  ].sort((a, b) => a.changed_at.localeCompare(b.changed_at));
  const items = all.slice(0, limit);
  const more = all.length > limit || [meals, water, weight, gone].some((r) => (r.data?.length ?? 0) >= limit);
  return { items, cursor: items.at(-1)?.changed_at ?? since, more: more && items.length > 0 };
}
