import "server-only";
import { dueOccurrence, NOTIFICATION_KINDS, NOTIFICATION_TEXT, type PrefRow } from "./notifications";
import { sendPush, type PushSubRow } from "./push";
import type { createAdminClient } from "./supabase/server";

/**
 * Sends every reminder that is due right now (within its 15-minute window).
 * Called by the 5-minute scheduler (/api/cron/notifications) and by admins
 * from Administration → Reminders.
 */
export async function sendDueReminders(admin: ReturnType<typeof createAdminClient>) {
  const { data: prefs } = await admin.from("notification_preferences").select("user_id, kind, enabled, time_local, days").eq("enabled", true).in("kind", [...NOTIFICATION_KINDS]);
  if (!prefs?.length) return { sent: 0, failed: 0 };
  const userIds = [...new Set(prefs.map((p) => p.user_id))];
  const [{ data: profiles }, { data: subs }] = await Promise.all([
    admin.from("profiles").select("id, timezone, status").in("id", userIds),
    admin.from("push_subscriptions").select("*").in("user_id", userIds),
  ]);
  const tz = new Map((profiles ?? []).filter((p) => p.status === "active").map((p) => [p.id, p.timezone as string]));
  const now = new Date();
  let sent = 0;
  let failed = 0;

  for (const p of prefs as PrefRow[]) {
    const zone = tz.get(p.user_id);
    if (!zone) continue;
    const occurrence = dueOccurrence(p, zone, now);
    if (!occurrence) continue;
    // Claim this occurrence first; unique constraint prevents duplicates across overlapping runs.
    const claim = await admin.from("notification_delivery_log").insert({ user_id: p.user_id, kind: p.kind, occurrence_key: occurrence, status: "sent" });
    if (claim.error) continue; // already sent
    const userSubs = (subs ?? []).filter((s) => s.user_id === p.user_id);
    if (!userSubs.length) {
      await admin.from("notification_delivery_log").update({ status: "skipped", detail: "no subscription" }).match({ user_id: p.user_id, kind: p.kind, occurrence_key: occurrence });
      continue;
    }
    const results = await sendPush(userSubs as PushSubRow[], NOTIFICATION_TEXT[p.kind]);
    const anyOk = results.some((r) => r.ok);
    if (anyOk) sent++;
    else {
      failed++;
      await admin.from("notification_delivery_log").update({ status: "failed" }).match({ user_id: p.user_id, kind: p.kind, occurrence_key: occurrence });
    }
  }
  return { sent, failed };
}
