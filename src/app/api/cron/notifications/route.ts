import { after, NextResponse } from "next/server";
import { logAppError } from "@/lib/api";
import { syncGarmin } from "@/lib/health/garmin";
import { isAuthorizedCron } from "@/lib/cron";
import { integrations } from "@/lib/env";
import { sendDueReminders as sendDue } from "@/lib/reminders";
import { dueScans, runScan } from "@/lib/scans";
import { createAdminClient } from "@/lib/supabase/server";

export const maxDuration = 60;

/**
 * Sends due reminders. Intended to be called every 5–10 minutes by Supabase
 * pg_cron (free). Duplicate sends are prevented by a unique delivery log row
 * per (user, kind, local date).
 */
export async function GET(req: Request) {
  if (!isAuthorizedCron(req)) {
    // Recorded so Administration → Reminders can show "the scheduler is calling, but its secret is wrong".
    await createAdminClient()
      .from("maintenance_runs")
      .upsert({ job: "notifications_unauthorized", last_run_at: new Date().toISOString() })
      .then(
        () => undefined,
        () => undefined,
      );
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  // Scans whose worker died and whose phone is gone. The app and the cards on Home pick the rest up sooner.
  // Last, and after answering, so a slow AI can never hold up reminders.
  after(async () => {
    await Promise.all((await dueScans({ limit: 4 }).catch(() => [])).map((id) => runScan(id, 0)));
  });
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
