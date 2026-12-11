import { aggregate, type UsageRow } from "@/lib/admin";
import { RUN_FEATURES } from "@/lib/ai/settings";
import { handler, HttpError, ok, requireAdmin } from "@/lib/api";
import { runEnabledFor } from "@/lib/run/access";
import { createAdminClient } from "@/lib/supabase/server";

/**
 * Fuel Run operational metrics. Counts only — never injury notes, feedback
 * text or coach conversations.
 */
export const GET = handler(async () => {
  await requireAdmin();
  if (!runEnabledFor()) throw new HttpError(404, "not_found", "Fuel Run is switched off.");
  const admin = createAdminClient();
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
  const head = (table: string) => admin.from(table).select("id", { count: "exact", head: true });
  const c = (p: PromiseLike<{ count: number | null }>) => Promise.resolve(p).then((r) => r.count ?? 0);
  const [onboarded, activePlans, plans, completedWorkouts, evaluations, applied, proposedMajor, usage, errors] = await Promise.all([
    admin.from("runner_profiles").select("user_id", { count: "exact", head: true }).eq("onboarding_status", "completed").then((r) => r.count ?? 0),
    c(head("training_plans").in("status", ["active", "paused"])),
    c(head("training_plans")),
    c(head("workout_results")),
    c(head("training_adjustments")),
    c(head("training_adjustments").eq("status", "applied")),
    c(head("training_adjustments").eq("classification", "major").eq("status", "proposed")),
    admin.from("ai_usage_logs").select("id,user_id,feature,provider,model,status,input_tokens,output_tokens,cached_input_tokens,audio_seconds,estimated_cost_usd,duration_ms,error_category,created_at").gte("created_at", monthStart).limit(50000),
    admin.from("app_error_logs").select("message, created_at").ilike("message", "Fuel Run%").order("created_at", { ascending: false }).limit(20),
  ]);
  const rows = (usage.data ?? []) as UsageRow[];
  const run = rows.filter((r) => (RUN_FEATURES as readonly string[]).includes(r.feature));
  const fuel = rows.filter((r) => !(RUN_FEATURES as readonly string[]).includes(r.feature));
  const cost = (rs: UsageRow[]) => rs.filter((r) => r.status !== "blocked").reduce((s, r) => s + Number(r.estimated_cost_usd), 0);
  return ok({
    counts: { onboarded, activePlans, plans, completedWorkouts, evaluations, applied, proposedMajor },
    month: { fuelCost: cost(fuel), runCost: cost(run), runRequests: run.filter((r) => r.status === "success").length, avgRunCost: run.filter((r) => r.status === "success").length ? cost(run) / run.filter((r) => r.status === "success").length : null },
    runByFeature: aggregate(run, (r) => r.feature),
    runByModel: aggregate(run, (r) => `${r.provider}|${r.model}`),
    runByUser: aggregate(run, (r) => r.user_id ?? "deleted"),
    errors: errors.data ?? [],
  });
});
