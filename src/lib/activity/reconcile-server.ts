import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { findDuplicatePairs, type ReconcileWorkout } from "./reconcile";

const SELECT = "id, activity, status, source, local_date, logged_at, duration_min, distance_km, calories, excluded, matched_entry_id";
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/**
 * Detect and reconcile duplicate workouts for the given dates. Nothing is ever
 * deleted: the manual entry is linked to the imported one (so only one counts)
 * and a workout_duplicates row records the decision.
 *   planned → completed by the import (silent)
 *   high    → linked automatically, user notified once (with Undo)
 *   uncertain → linked provisionally, user asked to confirm
 * Pass the service-role client together with `userId` (it bypasses RLS).
 */
export async function reconcileDates(db: SupabaseClient, userId: string, dates: string[]) {
  const unique = [...new Set(dates)].filter(Boolean);
  if (!unique.length) return 0;
  const [{ data: rows }, { data: decided }, { data: settings }] = await Promise.all([
    db.from("exercise_entries").select(SELECT).eq("user_id", userId).in("local_date", unique),
    db.from("workout_duplicates").select("manual_id, imported_id, local_date").eq("user_id", userId).in("local_date", unique),
    db.from("activity_settings").select("primary_source, effective_from").eq("user_id", userId).order("effective_from", { ascending: false }).limit(1),
  ]);
  const primary = (settings?.[0]?.primary_source ?? "manual") as "manual" | "apple_health" | "garmin" | "strava";
  let changed = 0;
  for (const date of unique) {
    const ws: ReconcileWorkout[] = (rows ?? []).filter((r) => r.local_date === date).map((r) => ({ ...r, duration_min: n(r.duration_min), distance_km: n(r.distance_km), calories: n(r.calories) }));
    const pairs = findDuplicatePairs(ws, (decided ?? []).filter((d) => d.local_date === date), primary);
    for (const p of pairs) {
      const planned = p.manual.status === "planned";
      const patch: Record<string, unknown> = { matched_entry_id: p.imported.id, updated_at: new Date().toISOString() };
      if (planned) Object.assign(patch, { status: "completed", completed_at: p.imported.logged_at });
      const { error } = await db.from("workout_duplicates").insert({
        user_id: userId,
        local_date: date,
        manual_id: p.manual.id,
        imported_id: p.imported.id,
        confidence: p.confidence,
        status: planned ? "resolved" : p.confidence === "high" ? "auto" : "pending",
        resolution: planned ? "keep_imported" : null,
        notified: planned,
        resolved_at: planned ? new Date().toISOString() : null,
      });
      if (error) continue; // another request reconciled this pair first
      await db.from("exercise_entries").update(patch).eq("id", p.manual.id).eq("user_id", userId);
      changed++;
    }
  }
  return changed;
}

export type DuplicateAction = "keep_imported" | "keep_manual" | "keep_both" | "ack";

/** Apply the user's choice. Both records are kept; only which one counts changes. */
export async function resolveDuplicate(db: SupabaseClient, userId: string, id: string, action: DuplicateAction) {
  const { data: d } = await db.from("workout_duplicates").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
  if (!d) return null;
  const now = new Date().toISOString();
  if (action === "ack") {
    await db.from("workout_duplicates").update({ notified: true }).eq("id", id);
    return d;
  }
  const manualPatch = action === "keep_imported" ? { matched_entry_id: d.imported_id } : { matched_entry_id: null };
  await db.from("exercise_entries").update({ ...manualPatch, excluded: false, updated_at: now }).eq("id", d.manual_id).eq("user_id", userId);
  await db.from("exercise_entries").update({ excluded: action === "keep_manual", updated_at: now }).eq("id", d.imported_id).eq("user_id", userId);
  await db.from("workout_duplicates").update({ status: "resolved", resolution: action, notified: true, resolved_at: now }).eq("id", id);
  return d;
}
