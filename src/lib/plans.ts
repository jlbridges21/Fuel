import "server-only";
import type { AiFeature } from "./ai/settings";
import { currentSubscription, settlePlan } from "./ops/billing/apply";
import type { SubscriptionView } from "./subscription-types";
import { createAdminClient } from "./supabase/server";

export const PLANS = ["trial", "monthly", "annual", "comp"] as const;
export type Plan = (typeof PLANS)[number];

export const PLAN_LABEL: Record<Plan, string> = {
  trial: "Free trial",
  monthly: "Monthly",
  annual: "Annual",
  comp: "Complimentary",
};

/** AI requests that count as a "scan" on the free trial. One meal = one request, however many photos. */
export const SCAN_FEATURES: AiFeature[] = ["photo", "label", "text"];

export interface ScanAllowance {
  plan: Plan;
  /** null = unlimited (paid, complimentary, or admin). */
  limit: number | null;
  used: number;
  remaining: number | null;
}

/** Scans used so far. Successful and in-flight requests count; failed ones don't. */
export async function scansUsed(userIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!userIds.length) return out;
  // Page through the rows (the API returns at most 1,000 per request).
  for (let from = 0; from < 200_000; from += 1000) {
    let q = createAdminClient().from("ai_usage_logs").select("user_id");
    // A long id list would overflow the request URL; for many users, count everyone and pick out the ones asked for.
    if (userIds.length <= 100) q = q.in("user_id", userIds);
    const { data } = await q
      .in("feature", SCAN_FEATURES)
      .in("status", ["success", "pending"])
      .order("id")
      .range(from, from + 999);
    for (const r of data ?? []) if (r.user_id) out.set(r.user_id as string, (out.get(r.user_id as string) ?? 0) + 1);
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function scanAllowance(userId: string): Promise<ScanAllowance> {
  const { data: p, error } = await createAdminClient().from("profiles").select("plan, trial_scan_limit, role").eq("id", userId).maybeSingle();
  // Before the plans migration has run (no plan column yet), never limit anyone.
  if (error || !p) return { plan: "comp", limit: null, used: 0, remaining: null };
  const saved = ((p.plan as Plan | undefined) ?? "trial") as Plan;
  const plan = await settlePlan(userId, saved).catch(() => saved);
  if (plan !== "trial" || p.role === "super_admin") return { plan, limit: null, used: 0, remaining: null };
  const limit = (p.trial_scan_limit as number | undefined) ?? 50;
  const { count } = await createAdminClient()
    .from("ai_usage_logs")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .in("feature", SCAN_FEATURES)
    .in("status", ["success", "pending"]);
  const used = count ?? 0;
  return { plan, limit, used, remaining: Math.max(0, limit - used) };
}

export interface PlanStatus extends ScanAllowance {
  subscription: SubscriptionView | null;
}

/** Plan, free scans and subscription, for the person's own screens. */
export async function planStatus(userId: string): Promise<PlanStatus> {
  const allowance = await scanAllowance(userId);
  return { ...allowance, subscription: allowance.plan === "comp" ? null : await currentSubscription(userId).catch(() => null) };
}
