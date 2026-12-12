import "server-only";
import { disconnectStrava } from "./health/strava";
import { createAdminClient } from "./supabase/server";

/** Remove every storage object under a user's folder in a bucket. */
export async function removeUserFolder(bucket: string, userId: string): Promise<number> {
  const admin = createAdminClient();
  let removed = 0;
  for (let i = 0; i < 50; i++) {
    const { data, error } = await admin.storage.from(bucket).list(userId, { limit: 100 });
    if (error) throw error;
    if (!data?.length) break;
    const paths = data.map((f) => `${userId}/${f.name}`);
    const { error: rmErr } = await admin.storage.from(bucket).remove(paths);
    if (rmErr) throw rmErr;
    removed += paths.length;
    if (data.length < 100) break;
  }
  return removed;
}

/**
 * Permanently delete a user: storage files first (so nothing is orphaned),
 * then the auth user (cascades to all user-owned rows). AI usage records are
 * kept anonymized (user_id set null) for platform cost accounting.
 */
export async function deleteUserCompletely(userId: string) {
  await removeUserFolder("meal-photos", userId);
  await removeUserFolder("progress-photos", userId);
  // Revoke Point & Eat's Strava access so the athlete's authorization doesn't outlive the account.
  await disconnectStrava(userId).catch(() => undefined);
  const admin = createAdminClient();
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) throw error;
}
