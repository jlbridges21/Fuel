import "server-only";
import { logAppError } from "./api";
import { settleOverduePlans } from "./ops/billing/apply";
import { purgeOldScans } from "./scans";
import { purgeExpiredStrava, processStravaEvents } from "./health/strava";
import { syncAllCalendars } from "./training/server";
import { allRows, chunks } from "./supabase/all-rows";
import { createAdminClient } from "./supabase/server";

/**
 * Idempotent maintenance:
 *  1. Delete meal photos older than 90 days (files via Storage API, then mark
 *     the DB reference deleted). Meals, ingredients and nutrition are untouched.
 *  2. Remove files for soft-deleted meals older than 7 days.
 *  3. Remove orphaned uploads (no DB reference, older than 24 h).
 *  4. Close out abandoned AI budget reservations and expired cache rows.
 * Progress photos are never touched.
 */
export async function runCleanup() {
  const admin = createAdminClient();
  const result = { expiredPhotos: 0, deletedMealPhotos: 0, orphans: 0, staleReservations: 0, cacheRows: 0, stravaExpired: 0, stravaEvents: 0, trainingCalendars: 0, scans: 0, plansEnded: 0, errors: 0 };
  const nowIso = new Date().toISOString();
  await admin.from("maintenance_runs").upsert({ job: "cleanup", last_run_at: nowIso });

  const purge = async (rows: Array<{ id: string; storage_path: string }>) => {
    if (!rows.length) return 0;
    const { error } = await admin.storage.from("meal-photos").remove(rows.map((r) => r.storage_path));
    if (error) {
      result.errors++;
      await logAppError("cleanup", "Photo removal failed", { detail: { count: rows.length } });
      return 0;
    }
    await admin.from("food_entry_photos").update({ deleted_at: nowIso }).in("id", rows.map((r) => r.id));
    return rows.length;
  };

  // 1. Expired (90-day) photos, in batches
  for (let i = 0; i < 20; i++) {
    const { data } = await admin.from("food_entry_photos").select("id, storage_path").is("deleted_at", null).lte("expires_at", nowIso).limit(100);
    if (!data?.length) break;
    const n = await purge(data);
    result.expiredPhotos += n;
    if (n === 0 || data.length < 100) break;
  }

  // 2. Photos of meals deleted more than 7 days ago
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const { data: deletedEntries } = await admin.from("food_entries").select("id").not("deleted_at", "is", null).lte("deleted_at", weekAgo).limit(500);
  if (deletedEntries?.length) {
    for (const ids of chunks(deletedEntries.map((e) => e.id as string))) {
      const { data } = await admin.from("food_entry_photos").select("id, storage_path").is("deleted_at", null).in("entry_id", ids);
      result.deletedMealPhotos += await purge(data ?? []);
    }
  }

  // 3. Orphaned uploads (failed/canceled analyses)
  const dayAgo = Date.now() - 86_400_000;
  const { data: users } = await allRows<{ id: string }>((from, to) => admin.from("profiles").select("id").order("id").range(from, to));
  for (const u of users) {
    const { data: files } = await admin.storage.from("meal-photos").list(u.id, { limit: 200, sortBy: { column: "created_at", order: "asc" } });
    const old = (files ?? []).filter((f) => f.created_at && new Date(f.created_at).getTime() < dayAgo).map((f) => `${u.id}/${f.name}`);
    if (!old.length) continue;
    const found = await Promise.all(chunks(old).map((paths) => admin.from("food_entry_photos").select("storage_path").in("storage_path", paths)));
    const scans = await admin.from("scans").select("photo_paths").eq("user_id", u.id).in("status", ["queued", "processing", "review", "no_food", "failed"]);
    // Never delete a photo because a lookup failed: without a full answer, a photo in use looks like a leftover.
    if (scans.error || found.some((r) => r.error)) {
      result.errors++;
      continue;
    }
    const referenced = new Set([...found.flatMap((r) => (r.data ?? []).map((x) => x.storage_path as string)), ...(scans.data ?? []).flatMap((s) => s.photo_paths as string[])]);
    const orphans = old.filter((p) => !referenced.has(p));
    if (orphans.length) {
      const { error } = await admin.storage.from("meal-photos").remove(orphans);
      if (error) result.errors++;
      else result.orphans += orphans.length;
    }
  }

  // 4. Housekeeping
  const { data: stale } = await admin.rpc("expire_stale_ai_reservations");
  result.staleReservations = Number(stale ?? 0);
  const { count } = await admin.from("nutrition_cache").delete({ count: "exact" }).lt("expires_at", nowIso);
  result.cacheRows = count ?? 0;
  await admin.from("oauth_states").delete().lt("expires_at", nowIso);
  await admin.from("deleted_items").delete().lt("deleted_at", new Date(Date.now() - 30 * 86_400_000).toISOString());
  await admin.from("device_keys").delete().lt("revoked_at", new Date(Date.now() - 30 * 86_400_000).toISOString());
  result.scans = await purgeOldScans().catch(() => 0);
  // Subscriptions whose ending never reached us.
  result.plansEnded = await settleOverduePlans().catch(() => 0);

  // 5. Strava: retention limit (API policy) and any webhook events that weren't processed yet
  try {
    result.stravaExpired = await purgeExpiredStrava();
    // Leftover results from the removed Fuel Run feature follow the same retention limit.
    await admin.from("workout_results").delete().lt("retain_until", nowIso);
    result.stravaEvents = (await processStravaEvents({ limit: 50 })).processed;
  } catch {
    result.errors++;
    await logAppError("cleanup", "Strava maintenance failed");
  }

  // 6. Training calendars (Runna etc.): refresh upcoming sessions daily.
  try {
    result.trainingCalendars = await syncAllCalendars();
  } catch {
    result.errors++;
    await logAppError("cleanup", "Training calendar sync failed");
  }

  await admin.from("maintenance_runs").upsert({
    job: "cleanup",
    last_run_at: nowIso,
    ...(result.errors === 0 ? { last_success_at: new Date().toISOString() } : {}),
    detail: result,
  });
  return result;
}
