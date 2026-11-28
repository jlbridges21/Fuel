import { NextResponse } from "next/server";
import { runCleanup } from "@/lib/cleanup";
import { isAuthorizedCron } from "@/lib/cron";

export const maxDuration = 60;

/** Daily maintenance (Vercel Cron and/or Supabase pg_cron). */
export async function GET(req: Request) {
  if (!isAuthorizedCron(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, result: await runCleanup() });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
export const POST = GET;
