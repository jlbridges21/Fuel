import "server-only";
import { serverEnv } from "../../env";
import { createAdminClient } from "../../supabase/server";
import type { ResolvedRange } from "../range";
import { getOpsSettings } from "../state";
import {
  cac,
  channelKey,
  costPerSignup,
  grossMargin,
  kpi,
  num,
  paybackMonths,
  ratio,
  type CohortCellRaw,
  type FunnelStepRaw,
  type KpiValue,
} from "./math";

export type { KpiValue } from "./math";

/**
 * Admin analytics getters. All aggregation runs in Postgres (functions in
 * supabase/migrations/20261214000001_admin_platform.sql) so results are exact at
 * any scale; these wrappers only reshape. Callers must have checked the
 * viewer's role (requireStaff / cron auth) first — they use the service role.
 */

type Json = Record<string, unknown>;

async function rpc<T>(fn: string, args: Json): Promise<T> {
  const { data, error } = await createAdminClient().rpc(fn, args);
  if (error) {
    const err = new Error(`${fn}: ${error.message}`) as Error & { code?: string };
    err.code = error.code;
    throw err;
  }
  return data as T;
}

// ============================================================================ KPIs

/**
 * Headline numbers for a date range, each with the previous same-length period
 * (for "compare to previous period"). Used by the Overview page, admin digests
 * and monthly reports.
 *
 * Definitions ("users" = profiles with role 'user'; money in USD; revenue only
 * from environment = 'PRODUCTION'):
 * - totalUsers: accounts created before the period end.
 * - newSignups: accounts created in the period.
 * - activeTrials: right now — plan 'trial', account active, scans remaining > 0. Point-in-time (previous = null).
 * - paidConversions: users whose first payment happened in the period.
 * - trialToPaid: share of the period's sign-ups who have paid (so far). Fraction 0–1.
 * - payingSubscribers / mrrUsd: at the period end (live status for "now"). MRR = monthly price, annual ÷ 12.
 * - netRevenueUsd / grossRevenueUsd: transactions in the period, after / before store fees; refunds subtract.
 * - churnedSubscribers: paid subscriptions that expired or were refunded in the period.
 * - churnRate: churnedSubscribers ÷ subscribers at the period start (fraction).
 * - dau / wau / mau: distinct users active (app opened, meal logged or scan) in the 1 / 7 / 30 days before the period end.
 * - stickiness: dau ÷ mau.
 * - scans: successful photo/label/text scans in the period.
 * - aiSpendUsd: AI cost in the period. aiSpendMonthToDateUsd + aiBudgetMonthlyUsd: this calendar month vs the monthly budget.
 * - grossMargin: (net revenue − AI spend) ÷ net revenue in the period; null without revenue.
 * - emailsSent / emailOpenRate: emails sent in the period (not tests) and opened ÷ delivered (or ÷ sent if no delivery data).
 * - openSupportTickets: support messages not resolved, right now (previous = null).
 * - topSources: up to 5 first-touch sources of the period's sign-ups.
 */
export interface KpiSummary {
  range: ResolvedRange;
  totalUsers: KpiValue;
  newSignups: KpiValue;
  activeTrials: KpiValue;
  paidConversions: KpiValue;
  trialToPaid: KpiValue;
  payingSubscribers: KpiValue;
  mrrUsd: KpiValue;
  netRevenueUsd: KpiValue;
  grossRevenueUsd: KpiValue;
  churnedSubscribers: KpiValue;
  churnRate: KpiValue;
  dau: KpiValue;
  wau: KpiValue;
  mau: KpiValue;
  stickiness: KpiValue;
  scans: KpiValue;
  aiSpendUsd: KpiValue;
  aiSpendMonthToDateUsd: number;
  aiBudgetMonthlyUsd: number;
  grossMargin: KpiValue;
  emailsSent: KpiValue;
  emailOpenRate: KpiValue;
  openSupportTickets: KpiValue;
  topSources: Array<{ source: string; signups: number; paid: number }>;
  /** When these numbers were computed (ISO). */
  generatedAt: string;
}

interface KpiRow {
  total_users: number;
  new_signups: number;
  cohort_converted: number;
  paid_conversions: number;
  paying_subscribers: number;
  subscribers_at_start: number;
  mrr_usd: number;
  gross_revenue_usd: number;
  net_revenue_usd: number;
  churned_subscribers: number;
  cancellations: number;
  dau: number;
  wau: number;
  mau: number;
  scans: number;
  ai_spend_usd: number;
  emails_sent: number;
  emails_delivered: number;
  emails_opened: number;
  top_sources: Array<{ source: string; signups: number; paid: number }>;
}

function derive(r: KpiRow) {
  const delivered = num(r.emails_delivered);
  return {
    totalUsers: num(r.total_users),
    newSignups: num(r.new_signups),
    paidConversions: num(r.paid_conversions),
    trialToPaid: ratio(num(r.cohort_converted), num(r.new_signups)),
    payingSubscribers: num(r.paying_subscribers),
    mrrUsd: num(r.mrr_usd),
    netRevenueUsd: num(r.net_revenue_usd),
    grossRevenueUsd: num(r.gross_revenue_usd),
    churnedSubscribers: num(r.churned_subscribers),
    churnRate: ratio(num(r.churned_subscribers), num(r.subscribers_at_start)),
    dau: num(r.dau),
    wau: num(r.wau),
    mau: num(r.mau),
    stickiness: ratio(num(r.dau), num(r.mau)),
    scans: num(r.scans),
    aiSpendUsd: num(r.ai_spend_usd),
    grossMargin: grossMargin(num(r.net_revenue_usd), num(r.ai_spend_usd)),
    emailsSent: num(r.emails_sent),
    emailOpenRate: ratio(num(r.emails_opened), delivered > 0 ? delivered : num(r.emails_sent)),
  };
}

export async function getKpiSummary(range: ResolvedRange): Promise<KpiSummary> {
  const [cur, prev, now] = await Promise.all([
    rpc<KpiRow>("ops_kpis", { p_start: range.start, p_end: range.end }),
    range.prevStart && range.prevEnd ? rpc<KpiRow>("ops_kpis", { p_start: range.prevStart, p_end: range.prevEnd }) : Promise.resolve(null),
    rpc<{ active_trials: number; open_support_tickets: number; ai_spend_mtd_usd: number; ai_budget_usd: number | null }>("ops_kpis_now", {}),
  ]);
  const c = derive(cur);
  const p = prev ? derive(prev) : null;
  const pair = <K extends keyof typeof c>(k: K): KpiValue => kpi(c[k] as number | null, p ? (p[k] as number | null) : null);
  const budget = now.ai_budget_usd !== null && num(now.ai_budget_usd) > 0 ? num(now.ai_budget_usd) : serverEnv.monthlyBudgetDefault;
  return {
    range,
    totalUsers: pair("totalUsers"),
    newSignups: pair("newSignups"),
    activeTrials: kpi(num(now.active_trials)),
    paidConversions: pair("paidConversions"),
    trialToPaid: pair("trialToPaid"),
    payingSubscribers: pair("payingSubscribers"),
    mrrUsd: pair("mrrUsd"),
    netRevenueUsd: pair("netRevenueUsd"),
    grossRevenueUsd: pair("grossRevenueUsd"),
    churnedSubscribers: pair("churnedSubscribers"),
    churnRate: pair("churnRate"),
    dau: pair("dau"),
    wau: pair("wau"),
    mau: pair("mau"),
    stickiness: pair("stickiness"),
    scans: pair("scans"),
    aiSpendUsd: pair("aiSpendUsd"),
    aiSpendMonthToDateUsd: num(now.ai_spend_mtd_usd),
    aiBudgetMonthlyUsd: budget,
    grossMargin: pair("grossMargin"),
    emailsSent: pair("emailsSent"),
    emailOpenRate: pair("emailOpenRate"),
    openSupportTickets: kpi(num(now.open_support_tickets)),
    topSources: (cur.top_sources ?? []).map((s) => ({ source: s.source, signups: num(s.signups), paid: num(s.paid) })),
    generatedAt: new Date().toISOString(),
  };
}

export interface DailyPoint {
  day: string;
  signups: number;
  conversions: number;
  scans: number;
  aiSpendUsd: number;
}

/** Daily sign-ups, first paid conversions, scans and AI spend (UTC days). */
export async function getDailySeries(start: string, end: string): Promise<DailyPoint[]> {
  const rows = await rpc<Array<{ day: string; signups: number; conversions: number; scans: number; ai_spend_usd: number }>>("ops_daily_series", { p_start: start, p_end: end });
  return (rows ?? []).map((r) => ({ day: r.day, signups: num(r.signups), conversions: num(r.conversions), scans: num(r.scans), aiSpendUsd: num(r.ai_spend_usd) }));
}

/** The 30 UTC days ending at the range end (or now). */
export function last30Days(range: ResolvedRange, now = new Date()): { start: string; end: string } {
  const endMs = Math.min(new Date(range.end).getTime(), now.getTime());
  const endDay = new Date(endMs);
  const startDay = Date.UTC(endDay.getUTCFullYear(), endDay.getUTCMonth(), endDay.getUTCDate()) - 29 * 86_400_000;
  return { start: new Date(startDay).toISOString(), end: new Date(endMs).toISOString() };
}

// ============================================================================ Funnel

export interface FunnelResult {
  cohort: number;
  installTracked: boolean;
  steps: FunnelStepRaw[];
  sources: Array<{ source: string; users: number }>;
}

/**
 * Funnel for users who signed up in the range. `source` = first-touch source
 * (as in ops_attr_source, e.g. "tiktok", "direct", "unattributed"); `segmentRules`
 * = a saved segment's rules (shared grammar).
 */
export async function getFunnel(range: ResolvedRange, opts: { source?: string | null; segmentRules?: unknown } = {}): Promise<FunnelResult> {
  const r = await rpc<{ cohort: number; install_tracked: boolean; steps: FunnelStepRaw[]; sources: Array<{ source: string; users: number }> }>("ops_funnel", {
    p_start: range.start,
    p_end: range.end,
    p_source: opts.source || null,
    p_segment_rules: opts.segmentRules ?? null,
  });
  return {
    cohort: num(r.cohort),
    installTracked: Boolean(r.install_tracked),
    steps: (r.steps ?? []).map((s) => ({ key: s.key, reached: num(s.reached), in_order: num(s.in_order), median_seconds: s.median_seconds === null ? null : num(s.median_seconds) })),
    sources: (r.sources ?? []).map((s) => ({ source: s.source, users: num(s.users) })),
  };
}

// ============================================================================ Retention

export type RetentionBasis = "app_opened" | "scan_completed";

export interface ActivityPoint {
  day: string;
  dau: number;
  wau: number;
  mau: number;
  stickiness: number | null;
  scans: number;
  scansPerActiveUser: number | null;
  meals: number;
  mealsPerActiveUser: number | null;
}

export interface RetentionResult {
  basis: RetentionBasis;
  cohorts: CohortCellRaw[];
  summary: { cohort: number; days: Array<{ day: number; eligible: number; retained: number }> };
  activity: ActivityPoint[];
  featureMix: Array<{ bucket: string; photo: number; label: number; text: number }>;
  featureBucket: "day" | "week";
}

export async function getRetention(range: ResolvedRange, basis: RetentionBasis = "app_opened", weeks = 12): Promise<RetentionResult> {
  const end = new Date(Math.min(new Date(range.end).getTime(), Date.now())).toISOString();
  // Activity charts cover at most the last 180 days of the range.
  const start = new Date(Math.max(new Date(range.start).getTime(), new Date(end).getTime() - 180 * 86_400_000)).toISOString();
  const days = (new Date(end).getTime() - new Date(start).getTime()) / 86_400_000;
  const featureBucket = days > 60 ? "week" : "day";
  const [cohorts, summary, activity, mix] = await Promise.all([
    rpc<CohortCellRaw[]>("ops_retention_cohorts", { p_weeks: weeks, p_basis: basis }),
    rpc<RetentionResult["summary"]>("ops_retention_summary", { p_start: range.start, p_end: range.end, p_basis: basis }),
    rpc<Array<{ day: string; dau: number; wau: number; mau: number; scans: number; meals: number }>>("ops_active_users", { p_start: start, p_end: end }),
    rpc<Array<{ bucket: string; photo: number; label: number; text: number }>>("ops_feature_mix", { p_start: start, p_end: end, p_bucket: featureBucket }),
  ]);
  return {
    basis,
    cohorts: (cohorts ?? []).map((c) => ({ ...c, cohort_size: num(c.cohort_size), active_users: num(c.active_users), week_offset: num(c.week_offset) })),
    summary: { cohort: num(summary?.cohort), days: (summary?.days ?? []).map((d) => ({ day: num(d.day), eligible: num(d.eligible), retained: num(d.retained) })) },
    activity: (activity ?? []).map((a) => {
      const dau = num(a.dau);
      return {
        day: a.day,
        dau,
        wau: num(a.wau),
        mau: num(a.mau),
        stickiness: ratio(dau, num(a.mau)),
        scans: num(a.scans),
        scansPerActiveUser: ratio(num(a.scans), dau),
        meals: num(a.meals),
        mealsPerActiveUser: ratio(num(a.meals), dau),
      };
    }),
    featureMix: (mix ?? []).map((m) => ({ bucket: m.bucket, photo: num(m.photo), label: num(m.label), text: num(m.text) })),
    featureBucket,
  };
}

// ============================================================================ Unit economics

export interface UnitEconomics {
  aiCostUsd: number;
  scanCostUsd: number;
  scans: number;
  usersWithAiUse: number;
  activeUsers: number;
  payingUsers: number;
  netRevenueUsd: number;
  grossRevenueUsd: number;
  costPerActiveUser: number | null;
  costPerScan: number | null;
  revenuePerActiveUser: number | null;
  revenuePerPayingUser: number | null;
  grossMargin: number | null;
  /** Net revenue − AI cost ÷ active users. */
  marginPerActiveUser: number | null;
  byFeature: Array<{ feature: string; costUsd: number; requests: number; share: number | null }>;
  losersTotal: number;
  losers: Array<{ userId: string; email: string; plan: string; costUsd: number; revenueUsd: number }>;
}

export async function getUnitEconomics(range: ResolvedRange, limit = 50): Promise<UnitEconomics> {
  const r = await rpc<Json>("ops_unit_economics", { p_start: range.start, p_end: range.end, p_limit: limit });
  const ai = num(r.ai_cost_usd);
  const net = num(r.net_revenue_usd);
  const active = num(r.active_users);
  const byFeature = ((r.by_feature as Array<{ feature: string; cost_usd: number; requests: number }>) ?? []).map((f) => ({
    feature: f.feature,
    costUsd: num(f.cost_usd),
    requests: num(f.requests),
    share: ratio(num(f.cost_usd), ai),
  }));
  return {
    aiCostUsd: ai,
    scanCostUsd: num(r.scan_cost_usd),
    scans: num(r.scans),
    usersWithAiUse: num(r.users_with_ai_use),
    activeUsers: active,
    payingUsers: num(r.paying_users),
    netRevenueUsd: net,
    grossRevenueUsd: num(r.gross_revenue_usd),
    costPerActiveUser: ratio(ai, active),
    costPerScan: ratio(num(r.scan_cost_usd), num(r.scans)),
    revenuePerActiveUser: ratio(net, active),
    revenuePerPayingUser: ratio(net, num(r.paying_users_with_revenue) || num(r.paying_users)),
    grossMargin: grossMargin(net, ai),
    marginPerActiveUser: ratio(net - ai, active),
    byFeature,
    losersTotal: num(r.losers_total),
    losers: ((r.losers as Array<{ user_id: string; email: string; plan: string; cost_usd: number; revenue_usd: number }>) ?? []).map((l) => ({
      userId: l.user_id,
      email: l.email,
      plan: l.plan,
      costUsd: num(l.cost_usd),
      revenueUsd: num(l.revenue_usd),
    })),
  };
}

// ============================================================================ Attribution

export interface SourceRow {
  source: string;
  signups: number;
  trials: number;
  paid: number;
  revenueUsd: number;
  mrrUsd: number;
  spendUsd: number;
  costPerSignup: number | null;
  cac: number | null;
  /** Months for net MRR per paying user to repay CAC. */
  paybackMonths: number | null;
}

export interface BreakdownRow {
  key: string;
  source?: string;
  medium?: string;
  campaign?: string;
  signups: number;
  trials: number;
  paid: number;
  revenueUsd: number;
}

export interface AttributionResult {
  signups: number;
  bySource: SourceRow[];
  byCampaign: BreakdownRow[];
  byLanding: BreakdownRow[];
  byBlog: BreakdownRow[];
  /** Spend rows whose channel matched no source in this range. */
  unmatchedSpend: Array<{ channel: string; amountUsd: number }>;
  totalSpendUsd: number;
  storeFee: number;
}

export async function getAttribution(range: ResolvedRange): Promise<AttributionResult> {
  const [r, settings] = await Promise.all([rpc<Json>("ops_attribution", { p_start: range.start, p_end: range.end }), getOpsSettings()]);
  const fee = settings.storeFees.app_store;
  const spend = new Map<string, number>();
  for (const s of (r.spend as Array<{ channel: string; amount_usd: number }>) ?? []) spend.set(channelKey(s.channel), (spend.get(channelKey(s.channel)) ?? 0) + num(s.amount_usd));
  const matched = new Set<string>();
  const bySource: SourceRow[] = ((r.by_source as Array<Json>) ?? []).map((s) => {
    const source = String(s.source);
    const key = channelKey(source);
    const spendUsd = spend.get(key) ?? 0;
    if (spend.has(key)) matched.add(key);
    const paid = num(s.paid);
    const mrr = num(s.mrr_usd);
    const c = cac(spendUsd, paid);
    return {
      source,
      signups: num(s.signups),
      trials: num(s.trials),
      paid,
      revenueUsd: num(s.revenue_usd),
      mrrUsd: mrr,
      spendUsd,
      costPerSignup: costPerSignup(spendUsd, num(s.signups)),
      cac: c,
      paybackMonths: paybackMonths(c, paid > 0 && mrr > 0 ? (mrr * (1 - fee)) / paid : null),
    };
  });
  const breakdown = (rows: unknown, key: (x: Json) => string): BreakdownRow[] =>
    ((rows as Json[]) ?? []).map((x) => ({
      key: key(x),
      source: x.source as string | undefined,
      medium: x.medium as string | undefined,
      campaign: x.campaign as string | undefined,
      signups: num(x.signups),
      trials: num(x.trials),
      paid: num(x.paid),
      revenueUsd: num(x.revenue_usd),
    }));
  return {
    signups: num(r.signups),
    bySource,
    byCampaign: breakdown(r.by_campaign, (x) => `${x.source}|${x.medium}|${x.campaign}`),
    byLanding: breakdown(r.by_landing, (x) => String(x.landing_path)),
    byBlog: breakdown(r.by_blog, (x) => String(x.blog_slug)),
    unmatchedSpend: [...spend.entries()].filter(([k]) => !matched.has(k)).map(([channel, amountUsd]) => ({ channel, amountUsd })),
    totalSpendUsd: [...spend.values()].reduce((a, b) => a + b, 0),
    storeFee: fee,
  };
}
