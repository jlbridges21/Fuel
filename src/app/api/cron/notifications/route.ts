import { NextResponse } from "next/server";
import { logAppError } from "@/lib/api";
import { syncGarmin } from "@/lib/health/garmin";
import { isAuthorizedCron } from "@/lib/cron";
import { integrations } from "@/lib/env";
import { dueOccurrence, NOTIFICATION_TEXT, type PrefRow } from "@/lib/notifications";
import { sendPush, type PushSubRow } from "@/lib/push";
import { createAdminClient } from "@/lib/supabase/server";
import { runEnabledFor } from "@/lib/run/access";
import { runReminderRelevant } from "@/lib/run/notify";

export const maxDuration = 60;

/**
 * Sends due reminders. Intended to be called every 5–10 minutes by Supabase
 * pg_cron (free). Duplicate sends are prevented by a unique delivery log row
 * per (user, kind, local date).
 */
export async function GET(req: Request) {
  if (!isAuthorizedCron(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const garmin = await backgroundGarminSync();
  if (!integrations.push) return NextResponse.json({ ok: true, garmin, skipped: "push not configured" });
  const admin = createAdminClient();
  await admin.from("maintenance_runs").upsert({ job: "notifications", last_run_at: new Date().toISOString() });
  try {
    const result = await sendDue(admin);
    await admin.from("maintenance_runs").upsert({ job: "notifications", last_success_at: new Date().toISOString(), detail: result });
    return NextResponse.json({ ok: true, ...result, garmin });
  } catch (e) {
    await logAppError("notification", "Reminder job failed", { detail: { error: (e as Error).message?.slice(0, 200) } });
    return NextResponse.json({ ok: false, error: "Reminder job failed", garmin }, { status: 500 });
  }
}

async function sendDue(admin: ReturnType<typeof createAdminClient>) {
  const { data: prefs } = await admin.from("notification_preferences").select("user_id, kind, enabled, time_local, days").eq("enabled", true);
  if (!prefs?.length) return { sent: 0, failed: 0 };
  const userIds = [...new Set(prefs.map((p) => p.user_id))];
  const [{ data: profiles }, { data: subs }] = await Promise.all([
    admin.from("profiles").select("id, timezone, status, role").in("id", userIds),
    admin.from("push_subscriptions").select("*").in("user_id", userIds),
  ]);
  const tz = new Map((profiles ?? []).filter((p) => p.status === "active").map((p) => [p.id, p.timezone as string]));
  const runUsers = new Set((profiles ?? []).filter((p) => runEnabledFor(p.role)).map((p) => p.id));
  const now = new Date();
  let sent = 0;
  let failed = 0;

  for (const p of prefs as PrefRow[]) {
    const zone = tz.get(p.user_id);
    if (!zone) continue;
    const occurrence = dueOccurrence(p, zone, now);
    if (!occurrence) continue;
    if (p.kind.startsWith("run_") && !runUsers.has(p.user_id)) continue;
    if (p.kind.startsWith("run_") && !(await runReminderRelevant(admin, p.user_id, p.kind, occurrence).catch(() => false))) continue;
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

/** Piggybacks on this 5-minute job: refresh Garmin data at most every 3 hours per user (free, no AI). */
async function backgroundGarminSync() {
  const admin = createAdminClient();
  const cutoff = new Date(Date.now() - 3 * 3_600_000).toISOString();
  const { data } = await admin.from("health_integrations").select("user_id, last_attempt_at").eq("provider", "garmin").eq("status", "connected").or(`last_attempt_at.is.null,last_attempt_at.lt.${cutoff}`).limit(3);
  let synced = 0;
  for (const i of data ?? []) {
    try {
      await syncGarmin(i.user_id, 2);
      synced++;
    } catch {
      /* logged in syncGarmin */
    }
  }
  return synced;
}
export const POST = GET;
