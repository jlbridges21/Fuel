import "server-only";
import { check } from "../../api";
import { createAdminClient } from "../../supabase/server";
import type { ResolvedRange } from "../range";
import { LTV_FORMULA, computeLtv, grossMargin, monthlyChurnRate } from "./math";

/**
 * Billing metrics (PRODUCTION RevenueCat data only). Imported by the Revenue
 * page API and by reports/digests. All math runs in Postgres
 * (supabase/migrations/20261214000001_admin_platform.sql); this file only adds
 * ratios.
 */

export interface PlanBucket {
  subscribers: number;
  /** Monthly-normalised gross USD. */
  mrr: number;
}

export interface RevenuePeriod {
  start: string;
  end: string;
  days: number;
  /** Sales before refunds (USD, gross of store fees). */
  grossUsd: number;
  refundsUsd: number;
  storeFeesUsd: number;
  /** Gross − store fees − refunds (net of refunded fees). */
  netUsd: number;
  payments: number;
  refunds: number;
  /** refunds ÷ payments in the range. */
  refundRate: number | null;
  payingCustomers: number;
  mix: { monthlyGrossUsd: number; annualGrossUsd: number; otherGrossUsd: number };
  mrrStart: number;
  mrr: number;
  arr: number;
  subscribersStart: number;
  subscribers: number;
  newSubscribers: number;
  reactivatedSubscribers: number;
  churnedSubscribers: number;
  movement: { newMrr: number; reactivatedMrr: number; expansionMrr: number; contractionMrr: number; churnedMrr: number };
  /** Subscribers lost ÷ subscribers at the start of the range. */
  logoChurn: number | null;
  /** (churned + contraction MRR) ÷ starting MRR. */
  revenueChurn: number | null;
  /** Logo churn converted to a 30-day rate. */
  monthlyChurn: number | null;
  /** MRR ÷ paying subscribers at the end of the range. */
  arpu: number | null;
  byPlan: Record<string, PlanBucket>;
  /** Current subscription rows by status (not range-bound). */
  subscriptionsByStatus: Record<string, number>;
  aiCostUsd: number;
  aiCostPayingUsd: number;
  /** (net − AI cost of all users) ÷ net. */
  grossMargin: number | null;
  /** (net − AI cost of paying users) ÷ net — used for LTV. */
  payingGrossMargin: number | null;
  ltv: number | null;
  ltvFormula: string;
  trialToPaid: { signups: number; converted: number; rate: number | null; medianDaysToPaid: number | null };
  cohorts: Array<{ month: string; signups: number; converted: number; rate: number | null }>;
}

export interface RevenueSummary {
  current: RevenuePeriod;
  previous: RevenuePeriod | null;
  /** Any production transaction or subscription exists at all. */
  hasData: boolean;
}

export interface MrrMovement {
  /** First day of the month, YYYY-MM-DD. */
  month: string;
  startingMrr: number;
  newMrr: number;
  reactivatedMrr: number;
  expansionMrr: number;
  contractionMrr: number;
  churnedMrr: number;
  endingMrr: number;
  startingSubscribers: number;
  endingSubscribers: number;
  newSubscribers: number;
  reactivatedSubscribers: number;
  churnedSubscribers: number;
}

const n = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null);

/** Shape the SQL JSON into RevenuePeriod (exported for tests). */
export function toRevenuePeriod(raw: Record<string, unknown>): RevenuePeriod {
  const tx = (raw.transactions ?? {}) as Record<string, unknown>;
  const mv = (raw.movement ?? {}) as Record<string, unknown>;
  const trial = (raw.trial_to_paid ?? {}) as Record<string, unknown>;
  const plans = (raw.by_plan ?? {}) as Record<string, { subscribers?: unknown; mrr?: unknown }>;
  const days = n(raw.days);
  const net = n(tx.net_usd);
  const payments = n(tx.payments);
  const mrrStart = n(mv.mrr_start);
  const mrr = n(mv.mrr_end);
  const subsStart = n(mv.subscribers_start);
  const subs = n(mv.subscribers_end);
  const churned = n(mv.churned_subscribers);
  const logoChurn = ratio(churned, subsStart);
  const monthlyChurn = monthlyChurnRate(logoChurn, days);
  const arpu = ratio(mrr, subs);
  const aiCost = n(raw.ai_cost_usd);
  const aiPaying = n(raw.ai_cost_paying_usd);
  const payingMargin = grossMargin(net, aiPaying);
  const signups = n(trial.signups);
  const converted = n(trial.converted);
  return {
    start: String(raw.start ?? ""),
    end: String(raw.end ?? ""),
    days,
    grossUsd: n(tx.gross_usd),
    refundsUsd: n(tx.refunds_usd),
    storeFeesUsd: n(tx.store_fees_usd),
    netUsd: net,
    payments,
    refunds: n(tx.refunds),
    refundRate: ratio(n(tx.refunds), payments),
    payingCustomers: n(tx.paying_customers),
    mix: { monthlyGrossUsd: n(tx.monthly_gross_usd), annualGrossUsd: n(tx.annual_gross_usd), otherGrossUsd: n(tx.other_gross_usd) },
    mrrStart,
    mrr,
    arr: n(raw.arr_end),
    subscribersStart: subsStart,
    subscribers: subs,
    newSubscribers: n(mv.new_subscribers),
    reactivatedSubscribers: n(mv.reactivated_subscribers),
    churnedSubscribers: churned,
    movement: { newMrr: n(mv.new_mrr), reactivatedMrr: n(mv.reactivated_mrr), expansionMrr: n(mv.expansion_mrr), contractionMrr: n(mv.contraction_mrr), churnedMrr: n(mv.churned_mrr) },
    logoChurn,
    revenueChurn: ratio(n(mv.churned_mrr) + n(mv.contraction_mrr), mrrStart),
    monthlyChurn,
    arpu,
    byPlan: Object.fromEntries(Object.entries(plans).map(([k, v]) => [k, { subscribers: n(v?.subscribers), mrr: n(v?.mrr) }])),
    subscriptionsByStatus: Object.fromEntries(Object.entries((raw.subscriptions_by_status ?? {}) as Record<string, unknown>).map(([k, v]) => [k, n(v)])),
    aiCostUsd: aiCost,
    aiCostPayingUsd: aiPaying,
    grossMargin: grossMargin(net, aiCost),
    payingGrossMargin: payingMargin,
    ltv: computeLtv(arpu, payingMargin, monthlyChurn),
    ltvFormula: LTV_FORMULA,
    trialToPaid: { signups, converted, rate: ratio(converted, signups), medianDaysToPaid: trial.median_days_to_paid === null || trial.median_days_to_paid === undefined ? null : n(trial.median_days_to_paid) },
    cohorts: ((raw.cohorts ?? []) as Array<Record<string, unknown>>).map((c) => ({ month: String(c.month), signups: n(c.signups), converted: n(c.converted), rate: ratio(n(c.converted), n(c.signups)) })),
  };
}

async function period(start: string, end: string): Promise<RevenuePeriod> {
  const raw = check(await createAdminClient().rpc("ops_revenue_summary", { p_start: start, p_end: end })) as Record<string, unknown>;
  return toRevenuePeriod(raw ?? {});
}

/** Revenue KPIs for a range plus the previous period (for deltas). */
export async function getRevenueSummary(range: ResolvedRange): Promise<RevenueSummary> {
  const admin = createAdminClient();
  const [current, previous, txCount, subCount] = await Promise.all([
    period(range.start, range.end),
    range.prevStart && range.prevEnd ? period(range.prevStart, range.prevEnd) : Promise.resolve(null),
    admin.from("revenue_transactions").select("id", { count: "exact", head: true }).eq("environment", "PRODUCTION"),
    admin.from("subscriptions").select("id", { count: "exact", head: true }).eq("environment", "PRODUCTION"),
  ]);
  return { current, previous, hasData: (txCount.count ?? 0) + (subCount.count ?? 0) > 0 };
}

/** Monthly MRR waterfall for the last `months` calendar months (max 36), oldest first. */
export async function getMrrMovements(months = 12): Promise<MrrMovement[]> {
  const rows = check(await createAdminClient().rpc("ops_mrr_movements", { p_months: Math.min(Math.max(Math.trunc(months), 1), 36) })) as Array<Record<string, unknown>>;
  return (rows ?? []).map((r) => ({
    month: String(r.month).slice(0, 10),
    startingMrr: n(r.starting_mrr),
    newMrr: n(r.new_mrr),
    reactivatedMrr: n(r.reactivated_mrr),
    expansionMrr: n(r.expansion_mrr),
    contractionMrr: n(r.contraction_mrr),
    churnedMrr: n(r.churned_mrr),
    endingMrr: n(r.ending_mrr),
    startingSubscribers: n(r.starting_subscribers),
    endingSubscribers: n(r.ending_subscribers),
    newSubscribers: n(r.new_subscribers),
    reactivatedSubscribers: n(r.reactivated_subscribers),
    churnedSubscribers: n(r.churned_subscribers),
  }));
}

/** Current MRR (USD, monthly-normalised gross). */
export async function getMrrNow(): Promise<number> {
  return n(check(await createAdminClient().rpc("ops_mrr_at", { p_ts: new Date().toISOString() })));
}
