import { handler, ok, requireAdmin } from "@/lib/api";
import { integrations, serverEnv } from "@/lib/env";
import { sendDueReminders } from "@/lib/reminders";
import { createAdminClient } from "@/lib/supabase/server";

/**
 * Reminder health for admins: is the 5-minute scheduler calling the app, did
 * recent reminders go out, and how many people have reminders and devices.
 */
export const GET = handler(async () => {
  await requireAdmin();
  const admin = createAdminClient();
  const [runs, log, prefs, subs] = await Promise.all([
    admin.from("maintenance_runs").select("job, last_run_at, last_success_at, detail").in("job", ["notifications", "notifications_unauthorized"]),
    admin.from("notification_delivery_log").select("kind, occurrence_key, status, detail, created_at, user_id").order("created_at", { ascending: false }).limit(25),
    admin.from("notification_preferences").select("user_id").eq("enabled", true),
    admin.from("push_subscriptions").select("user_id"),
  ]);
  const byJob = new Map((runs.data ?? []).map((r) => [r.job as string, r]));
  const job = byJob.get("notifications") ?? null;
  const unauthorized = byJob.get("notifications_unauthorized") ?? null;
  const lastRun = job?.last_run_at ? new Date(job.last_run_at as string).getTime() : 0;
  const healthy = Boolean(lastRun && Date.now() - lastRun < 15 * 60_000);
  const { data: emails } = await admin.from("profiles").select("id, email").in("id", [...new Set((log.data ?? []).map((l) => l.user_id as string))]);
  const emailById = new Map((emails ?? []).map((e) => [e.id as string, e.email as string]));
  return ok({
    pushConfigured: integrations.push,
    cronSecretSet: Boolean(serverEnv.cronSecret),
    schedulerHealthy: healthy,
    lastRunAt: job?.last_run_at ?? null,
    lastSuccessAt: job?.last_success_at ?? null,
    lastResult: job?.detail ?? null,
    lastUnauthorizedAt: unauthorized?.last_run_at ?? null,
    usersWithReminders: new Set((prefs.data ?? []).map((p) => p.user_id)).size,
    usersWithDevices: new Set((subs.data ?? []).map((p) => p.user_id)).size,
    recent: (log.data ?? []).map((l) => ({ kind: l.kind, date: l.occurrence_key, status: l.status, detail: l.detail, at: l.created_at, email: emailById.get(l.user_id as string) ?? null })),
    cronUrl: `${serverEnv.appUrl}/api/cron/notifications`,
  });
});

/** Send any reminders due right now, without waiting for the scheduler. */
export const POST = handler(async () => {
  await requireAdmin();
  const result = await sendDueReminders(createAdminClient());
  return ok({ result });
});
