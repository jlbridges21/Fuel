import { NextResponse } from "next/server";
import { logAppError } from "@/lib/api";
import { isAuthorizedCron } from "@/lib/cron";
import { emptyDigestCounts, runAdminDigests } from "@/lib/ops/digests/service";
import { markRun } from "@/lib/ops/state";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** Stop sending 5 s before Vercel's limit so state is always saved. */
const BUDGET_MS = 55_000;

/**
 * Admin digests + alerts. Called hourly by Supabase pg_cron
 * (supabase/scheduled-jobs.sql). Each person's digest goes out once per
 * period at their local send hour; alerts have a 24 h cooldown per person.
 */
export async function GET(req: Request) {
  if (!isAuthorizedCron(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const started = Date.now();
  let counts = emptyDigestCounts();
  let failure: string | null = null;
  try {
    counts = await runAdminDigests(started + BUDGET_MS);
  } catch (e) {
    failure = (e as Error).message?.slice(0, 200) || "admin digests failed";
    await logAppError("app", "Admin digests run failed", { detail: { error: failure } });
  }
  const detail = { ...counts, ms: Date.now() - started };
  await markRun("admin_digests", detail, failure);
  return NextResponse.json({ ok: !failure, ...detail }, { status: failure ? 500 : 200 });
}
