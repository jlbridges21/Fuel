import { createHash } from "crypto";
import { serverEnv } from "@/lib/env";
import { runEnabledFor } from "@/lib/run/access";
import { plansIcs, type ExportWorkout } from "@/lib/run/export";
import { normWorkout, WORKOUT_COLS } from "@/lib/run/server";
import { createAdminClient } from "@/lib/supabase/server";

/** Subscribable feed (reflects plan changes on each refresh by the calendar app). */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return new Response("Not found", { status: 404 });
  const hash = createHash("sha256").update(token).digest("hex");
  const admin = createAdminClient();
  const { data: runner } = await admin.from("runner_profiles").select("user_id").eq("calendar_token_hash", hash).maybeSingle();
  if (!runner) return new Response("Not found", { status: 404 });
  const [{ data: profile }, { data: plan }] = await Promise.all([
    admin.from("profiles").select("units, status, role").eq("id", runner.user_id).maybeSingle(),
    admin.from("training_plans").select("id, title").eq("user_id", runner.user_id).in("status", ["active", "paused"]).maybeSingle(),
  ]);
  if (!profile || profile.status !== "active" || !runEnabledFor(profile.role)) return new Response("Not found", { status: 404 });
  const { data: ws } = plan ? await admin.from("scheduled_workouts").select(WORKOUT_COLS).eq("plan_id", plan.id).eq("user_id", runner.user_id).order("scheduled_date") : { data: [] };
  const body = plansIcs((ws ?? []).map(normWorkout) as unknown as ExportWorkout[], profile.units, { calName: `Fuel Run${plan ? ` · ${plan.title}` : ""}`, appUrl: serverEnv.appUrl });
  return new Response(body, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=900" } });
}
