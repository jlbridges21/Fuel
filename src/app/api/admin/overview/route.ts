import { loadSettings } from "@/lib/ai/run";
import { projectMonthEnd } from "@/lib/ai/pricing";
import { aggregate, rangeSchema, resolveRange, type UsageRow } from "@/lib/admin";
import { handler, ok, parseQuery, requireAdmin } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/server";

/** Platform metrics. Never returns meal content, photos or conversations. */
export const GET = handler(async (req: Request) => {
  await requireAdmin();
  const q = parseQuery(req.url, rangeSchema);
  const { start, end } = resolveRange(q);
  const admin = createAdminClient();
  const settings = await loadSettings(true);

  let usageQ = admin.from("ai_usage_logs").select("id,user_id,feature,provider,model,status,input_tokens,output_tokens,cached_input_tokens,audio_seconds,estimated_cost_usd,duration_ms,error_category,created_at").order("created_at", { ascending: false }).limit(50000);
  if (start) usageQ = usageQ.gte("created_at", start);
  if (end) usageQ = usageQ.lt("created_at", end);

  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const thirtyAgo = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);

  const [usageRes, monthRes, profilesRes, mealsRes, activeRes] = await Promise.all([
    usageQ,
    admin.from("ai_usage_logs").select("estimated_cost_usd, created_at, status").gte("created_at", monthStart).limit(50000),
    admin.from("profiles").select("id, email, display_name, status"),
    admin.from("food_entries").select("id", { count: "exact", head: true }).is("deleted_at", null),
    admin.from("food_entries").select("user_id").gte("local_date", thirtyAgo).limit(20000),
  ]);
  const rows = (usageRes.data ?? []) as UsageRow[];
  const month = monthRes.data ?? [];
  const monthSpend = month.filter((r) => r.status !== "blocked").reduce((s, r) => s + Number(r.estimated_cost_usd), 0);
  const todaySpend = month.filter((r) => r.created_at >= todayStart).reduce((s, r) => s + Number(r.estimated_cost_usd), 0);
  const proj = projectMonthEnd(monthSpend, now);
  const completed = rows.filter((r) => r.status === "success" || r.status === "error");
  const success = completed.filter((r) => r.status === "success");
  const durations = completed.map((r) => r.duration_ms).filter((d): d is number => typeof d === "number");
  const profiles = profilesRes.data ?? [];
  const nameOf = new Map(profiles.map((p) => [p.id, p.display_name || p.email]));

  const byUser = aggregate(rows, (r) => r.user_id ?? "deleted").map((u) => {
    const mine = rows.filter((r) => (r.user_id ?? "deleted") === u.key);
    const feat = aggregate(mine, (r) => r.feature)[0]?.key ?? null;
    return {
      ...u,
      name: u.key === "deleted" ? "Deleted user" : nameOf.get(u.key) ?? "Unknown",
      scans: mine.filter((r) => r.feature === "photo" && r.status === "success").length,
      coach: mine.filter((r) => r.feature === "coach" && r.status === "success").length,
      topFeature: feat,
    };
  });

  return ok({
    range: { start, end },
    budget: {
      monthlyUsd: settings.budget.monthlyUsd,
      spentMonth: monthSpend,
      spentToday: todaySpend,
      remaining: Math.max(0, settings.budget.monthlyUsd - monthSpend),
      pctUsed: settings.budget.monthlyUsd > 0 ? monthSpend / settings.budget.monthlyUsd : 0,
      projected: proj.projected,
      projectionReliable: proj.reliable,
      warnPct1: settings.budget.warnPct1,
      warnPct2: settings.budget.warnPct2,
      hardLimit: settings.budget.hardLimit,
    },
    totals: {
      users: profiles.length,
      activeUsers: new Set((activeRes.data ?? []).map((r) => r.user_id)).size,
      meals: mealsRes.count ?? 0,
      scans: rows.filter((r) => r.feature === "photo" && r.status === "success").length,
      aiRequests: completed.length,
      blocked: rows.filter((r) => r.status === "blocked").length,
      rangeCost: completed.reduce((s, r) => s + Number(r.estimated_cost_usd), 0),
      successRate: completed.length ? success.length / completed.length : null,
      avgDurationMs: durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : null,
      avgScanCost: (() => {
        const scans = rows.filter((r) => r.feature === "photo" && r.status === "success");
        return scans.length ? scans.reduce((s, r) => s + Number(r.estimated_cost_usd), 0) / scans.length : null;
      })(),
    },
    byFeature: aggregate(rows, (r) => r.feature),
    byModel: aggregate(rows, (r) => `${r.provider}|${r.model}`).map((m) => ({ ...m, provider: m.key.split("|")[0], model: m.key.split("|")[1] })),
    byUser,
    daily: (() => {
      const m = new Map<string, number>();
      for (const r of completed) m.set(r.created_at.slice(0, 10), (m.get(r.created_at.slice(0, 10)) ?? 0) + Number(r.estimated_cost_usd));
      return [...m.entries()].sort().map(([date, cost]) => ({ date, cost }));
    })(),
  });
});
