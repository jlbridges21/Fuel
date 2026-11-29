import { handler, ok, requireAdmin } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/server";

/** Integration health only — never users' activity, weight or score values. */
export const GET = handler(async () => {
  await requireAdmin();
  const admin = createAdminClient();
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [integ, logs, profiles] = await Promise.all([
    admin.from("health_integrations").select("user_id, provider, method, status, credential_expires_at, last_success_at, last_attempt_at, last_error"),
    admin.from("health_sync_logs").select("provider, status, error, created_at").gte("created_at", weekAgo).order("created_at", { ascending: false }).limit(2000),
    admin.from("profiles").select("id, display_name, email"),
  ]);
  const names = new Map((profiles.data ?? []).map((p) => [p.id, p.display_name || p.email]));
  const l = logs.data ?? [];
  return ok({
    integrations: (integ.data ?? []).map((i) => ({ ...i, user: names.get(i.user_id) ?? "Unknown", user_id: undefined, expiringSoon: Boolean(i.credential_expires_at && new Date(i.credential_expires_at).getTime() - Date.now() < 10 * 86_400_000) })),
    counts: {
      garmin: (integ.data ?? []).filter((i) => i.provider === "garmin" && i.status === "connected").length,
      apple_health: (integ.data ?? []).filter((i) => i.provider === "apple_health" && i.status === "connected").length,
      strava: (integ.data ?? []).filter((i) => i.provider === "strava" && i.status === "connected").length,
      success7d: l.filter((x) => x.status === "success").length,
      failed7d: l.filter((x) => x.status !== "success").length,
    },
    recentErrors: l.filter((x) => x.status !== "success").slice(0, 20),
    note: "Health sync uses no AI and adds no AI cost.",
  });
});
