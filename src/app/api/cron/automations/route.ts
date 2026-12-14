import { NextResponse } from "next/server";
import { logAppError } from "@/lib/api";
import { isAuthorizedCron } from "@/lib/cron";
import { emptyCounts, runAutomations } from "@/lib/ops/automations/runner";
import { processDueBroadcasts } from "@/lib/ops/messaging/broadcasts";
import { markRun } from "@/lib/ops/state";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** Work stops 5s before Vercel's limit so state is always saved. */
const BUDGET_MS = 55_000;

/**
 * Automation + broadcast engine. Called every 5 minutes by Supabase pg_cron
 * (supabase/scheduled-jobs.sql → 'fuel-ops-automations'). Concurrent runs are
 * safe: enrollments are claimed with SKIP LOCKED leases and every send is idempotent.
 */
export async function GET(req: Request) {
  if (!isAuthorizedCron(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const started = Date.now();
  const deadline = started + BUDGET_MS;
  let counts = emptyCounts();
  let broadcasts: { sent: number; broadcasts: number } | { error: string } = { sent: 0, broadcasts: 0 };
  let failure: string | null = null;

  try {
    counts = await runAutomations(deadline - 12_000);
  } catch (e) {
    failure = (e as Error).message?.slice(0, 200) || "automations failed";
    await logAppError("app", "Automations run failed", { detail: { error: failure } });
  }

  try {
    const remaining = deadline - Date.now();
    if (remaining > 3_000) broadcasts = await processDueBroadcasts(Date.now() + remaining);
  } catch (e) {
    const msg = (e as Error).message?.slice(0, 200) || "broadcasts failed";
    broadcasts = { error: msg };
    failure ??= msg;
  }

  const detail = { ...counts, broadcasts, ms: Date.now() - started };
  await markRun("automations", detail, failure);
  return NextResponse.json({ ok: !failure, ...detail }, { status: failure ? 500 : 200 });
}
