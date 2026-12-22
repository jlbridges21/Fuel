import "server-only";
import { revokeApple } from "./apple";
import { logAppError } from "./api";
import { opsEnv, opsIntegrations } from "./env";
import { disconnectStrava } from "./health/strava";
import { createAdminClient } from "./supabase/server";

/** Remove every storage object under a user's folder in a bucket, however many there are. */
export async function removeUserFolder(bucket: string, userId: string): Promise<number> {
  const admin = createAdminClient();
  let removed = 0;
  let previousFirst: string | null = null;
  for (;;) {
    const { data, error } = await admin.storage.from(bucket).list(userId, { limit: 100 });
    if (error) throw error;
    if (!data?.length) return removed;
    // Deleting reported success but the same files are still there: stop rather than loop forever.
    if (data[0].name === previousFirst) throw new Error(`Couldn't empty ${bucket}`);
    previousFirst = data[0].name;
    const paths = data.map((f) => `${userId}/${f.name}`);
    const { error: rmErr } = await admin.storage.from(bucket).remove(paths);
    if (rmErr) throw rmErr;
    removed += paths.length;
  }
}

/** Delete the customer record at RevenueCat. This does not cancel an Apple subscription; only the person can. */
async function deleteRevenueCatCustomer(userId: string): Promise<boolean> {
  if (!opsIntegrations.revenuecatApi) return true;
  const r = await fetch(`${opsEnv.revenuecatApiBase}/v1/subscribers/${encodeURIComponent(userId)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${opsEnv.revenuecatApiKey}` },
    signal: AbortSignal.timeout(10_000),
  });
  return r.ok || r.status === 404;
}

/**
 * Permanently delete a user: storage files first (so nothing is orphaned),
 * then their access and records at outside services, then the auth user, which
 * cascades to every row they own (including devices for notifications). Cost,
 * billing and delivery records are kept without anything that identifies them.
 * An outside service being unavailable is logged and never keeps the account.
 */
export async function deleteUserCompletely(userId: string, opts: { appleToken?: string | null } = {}): Promise<{ apple: "revoked" | "none" | "failed" }> {
  await removeUserFolder("meal-photos", userId);
  await removeUserFolder("progress-photos", userId);
  const admin = createAdminClient();
  const { data } = await admin.auth.admin.getUserById(userId);
  const usesApple = data.user?.identities?.some((i) => i.provider === "apple") ?? false;

  // Revoke Point & Eat's Strava access so the athlete's authorization doesn't outlive the account.
  await disconnectStrava(userId).catch(() => undefined);
  const apple = usesApple ? await revokeApple(userId, opts.appleToken).catch(() => "failed" as const) : "none";
  if (usesApple && apple !== "revoked") await logAppError("app", "Apple access not revoked on account deletion", { detail: { result: apple } });
  if (!(await deleteRevenueCatCustomer(userId).catch(() => false))) await logAppError("app", "RevenueCat customer not deleted on account deletion", {});

  const { data: profile } = await admin.from("profiles").select("email").eq("id", userId).maybeSingle();
  const { error: eraseError } = await admin.rpc("erase_user_traces", { p_user_id: userId, p_email: profile?.email ?? data.user?.email ?? null });
  if (eraseError) throw eraseError;
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) throw error;
  return { apple };
}
