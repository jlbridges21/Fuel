/**
 * Monthly business report: the JSON shape served by /api/ops/reports/[month],
 * KPI rows, auto-generated highlights and the stacked CSV. Pure — shared by the
 * API (server) and the report page (client, types only).
 */
import type { MrrMovement, RevenueSummary } from "../billing/metrics";
import { fmtNum, fmtPct, fmtUsd } from "../format";
import type { DailyPoint, KpiSummary, SourceRow } from "../metrics";
import type { CohortRow, FunnelStep } from "../metrics/math";

export type KpiUnit = "num" | "usd" | "pct";

export interface ReportKpi {
  key: string;
  label: string;
  unit: KpiUnit;
  current: number | null;
  previous: number | null;
  /** Relative change (0.1 = +10%); for "pct" units the change in points (0.02 = +2 pts). */
  change: number | null;
  goodWhenUp: boolean;
  /** Host-relative dashboard page with details. */
  path: string;
}

export interface MonthlyReport {
  month: { key: string; title: string; label: string; start: string; end: string; prevStart: string | null; prevEnd: string | null; prevKey: string; isCurrent: boolean };
  generatedAt: string;
  revenueConfigured: boolean;
  revenueHasData: boolean;
  kpis: ReportKpi[];
  highlights: string[];
  daily: DailyPoint[];
  mrrMovements: MrrMovement[];
  funnel: { cohort: number; steps: FunnelStep[] };
  retention: {
    signups: number;
    days: Array<{ day: number; eligible: number; retained: number; rate: number | null }>;
    cohorts: CohortRow[];
  };
  unitEconomics: {
    aiCostUsd: number;
    scans: number;
    activeUsers: number;
    payingUsers: number;
    netRevenueUsd: number;
    costPerActiveUser: number | null;
    costPerScan: number | null;
    revenuePerActiveUser: number | null;
    revenuePerPayingUser: number | null;
    grossMargin: number | null;
    marginPerActiveUser: number | null;
    byFeature: Array<{ feature: string; costUsd: number; requests: number; share: number | null }>;
    unprofitableUsers: number;
  };
  revenue: { arpu: number | null; ltv: number | null; ltvFormula: string; refunds: number; refundsUsd: number; refundRate: number | null; arr: number; subscribers: number } | null;
  channels: SourceRow[];
}

type KpiIn = Pick<
  KpiSummary,
  "newSignups" | "paidConversions" | "trialToPaid" | "payingSubscribers" | "mrrUsd" | "netRevenueUsd" | "grossRevenueUsd" | "churnedSubscribers" | "churnRate" | "aiSpendUsd" | "grossMargin" | "scans" | "mau" | "emailsSent" | "emailOpenRate"
>;

function relChange(cur: number | null, prev: number | null): number | null {
  if (cur === null || prev === null || !Number.isFinite(cur) || !Number.isFinite(prev) || prev === 0) return null;
  return (cur - prev) / Math.abs(prev);
}

function row(key: string, label: string, unit: KpiUnit, current: number | null, previous: number | null, goodWhenUp: boolean, path: string): ReportKpi {
  const change = unit === "pct" ? (current !== null && previous !== null ? current - previous : null) : relChange(current, previous);
  return { key, label, unit, current, previous, change, goodWhenUp, path };
}

/** KPI tiles: the month vs the month before. Revenue numbers come from the billing module when it has data. */
export function buildReportKpis(k: KpiIn, rev: Pick<RevenueSummary, "current" | "previous" | "hasData"> | null): ReportKpi[] {
  const r = rev?.hasData ? rev : null;
  const rp = r?.previous ?? null;
  return [
    row("signups", "New sign-ups", "num", k.newSignups.current, k.newSignups.previous, true, "/funnel"),
    row("paid_conversions", "New paying customers", "num", k.paidConversions.current, k.paidConversions.previous, true, "/funnel"),
    row("trial_to_paid", "Trial → paid (of sign-ups)", "pct", k.trialToPaid.current, k.trialToPaid.previous, true, "/funnel"),
    row("paying_subscribers", "Paying subscribers", "num", r ? r.current.subscribers : k.payingSubscribers.current, r ? r.current.subscribersStart : k.payingSubscribers.previous, true, "/revenue"),
    row("mrr", "MRR (end of month)", "usd", r ? r.current.mrr : k.mrrUsd.current, r ? r.current.mrrStart : k.mrrUsd.previous, true, "/revenue"),
    row("net_revenue", "Net revenue", "usd", r ? r.current.netUsd : k.netRevenueUsd.current, r ? (rp?.netUsd ?? null) : k.netRevenueUsd.previous, true, "/revenue"),
    row("gross_revenue", "Gross revenue", "usd", r ? r.current.grossUsd : k.grossRevenueUsd.current, r ? (rp?.grossUsd ?? null) : k.grossRevenueUsd.previous, true, "/revenue"),
    row("churned", "Churned subscribers", "num", r ? r.current.churnedSubscribers : k.churnedSubscribers.current, r ? (rp?.churnedSubscribers ?? null) : k.churnedSubscribers.previous, false, "/revenue"),
    row("churn_rate", "Churn rate", "pct", r ? r.current.logoChurn : k.churnRate.current, r ? (rp?.logoChurn ?? null) : k.churnRate.previous, false, "/revenue"),
    row("ai_spend", "AI spend", "usd", k.aiSpendUsd.current, k.aiSpendUsd.previous, false, "/unit-economics"),
    row("gross_margin", "Gross margin", "pct", k.grossMargin.current, k.grossMargin.previous, true, "/unit-economics"),
    row("scans", "Scans", "num", k.scans.current, k.scans.previous, true, "/retention"),
    row("mau", "Monthly active users", "num", k.mau.current, k.mau.previous, true, "/retention"),
    row("emails_sent", "Emails sent", "num", k.emailsSent.current, k.emailsSent.previous, true, "/messages"),
    row("email_open_rate", "Email open rate", "pct", k.emailOpenRate.current, k.emailOpenRate.previous, true, "/messages"),
  ];
}

export function fmtKpi(unit: KpiUnit, v: number | null): string {
  if (unit === "usd") return fmtUsd(v, { cents: true });
  if (unit === "pct") return fmtPct(v);
  return fmtNum(v);
}

/** "+12%" / "−3 pts" / null. */
export function fmtKpiChange(k: Pick<ReportKpi, "unit" | "change">): string | null {
  if (k.change === null || !Number.isFinite(k.change)) return null;
  const sign = k.change > 0 ? "+" : k.change < 0 ? "−" : "±";
  if (k.unit === "pct") return `${sign}${(Math.abs(k.change) * 100).toFixed(1).replace(/\.0$/, "")} pts`;
  return `${sign}${fmtPct(Math.abs(k.change), 0)}`;
}

/** Minimum size for a change to be worth a highlight (avoid "+100%: 1 → 2"). */
function material(k: ReportKpi): boolean {
  const big = Math.max(Math.abs(k.current ?? 0), Math.abs(k.previous ?? 0));
  if (k.unit === "num") return big >= 5;
  if (k.unit === "usd") return big >= 10;
  return true;
}

/** Short auto-generated sentences about the month's biggest movers. */
export function buildHighlights(kpis: ReportKpi[], channels: Array<Pick<SourceRow, "source" | "signups" | "paid">>, opts: { isCurrent?: boolean; max?: number } = {}): string[] {
  const out: string[] = [];
  const comparable = kpis.filter((k) => k.change !== null && k.change !== 0 && k.current !== null && k.previous !== null && material(k));
  // Rank: relative change for counts/money, points ×4 for percentages (5 pts ≈ 20%).
  const score = (k: ReportKpi) => Math.abs(k.change!) * (k.unit === "pct" ? 4 : 1);
  const movers = [...comparable].sort((a, b) => score(b) - score(a)).slice(0, opts.max ?? 3);
  for (const k of movers) {
    const up = k.change! > 0;
    const good = up === k.goodWhenUp;
    const verb = up ? "rose" : "fell";
    const by = k.unit === "pct" ? `${(Math.abs(k.change!) * 100).toFixed(1).replace(/\.0$/, "")} points` : fmtPct(Math.abs(k.change!), 0);
    out.push(`${k.label} ${verb} ${by} to ${fmtKpi(k.unit, k.current)} (from ${fmtKpi(k.unit, k.previous)})${good ? "." : " — worth a look."}`);
  }
  if (!comparable.length) out.push("No month-over-month comparison yet: the previous month has no data for these numbers.");
  const top = [...channels].sort((a, b) => b.signups - a.signups)[0];
  if (top && top.signups > 0) out.push(`Top acquisition channel: ${top.source} with ${fmtNum(top.signups)} sign-up${top.signups === 1 ? "" : "s"} and ${fmtNum(top.paid)} paid.`);
  if (opts.isCurrent) out.push("This month isn't over yet: numbers are month-to-date and compared with the same number of days last month.");
  return out;
}

/** The whole report as stacked CSV tables: [title row headers, rows]. */
export function reportCsv(r: MonthlyReport): { headers: string[]; rows: unknown[][] } {
  const rows: unknown[][] = [];
  const section = (name: string, cols: string[], data: unknown[][]) => {
    rows.push([]);
    rows.push([`# ${name}`]);
    rows.push(cols);
    if (data.length) rows.push(...data);
    else rows.push(["(no data)"]);
  };
  rows.push(["Period", r.month.start.slice(0, 10), r.month.end.slice(0, 10)]);
  rows.push(["Compared with", r.month.prevStart?.slice(0, 10) ?? "", r.month.prevEnd?.slice(0, 10) ?? ""]);
  section(
    "KPIs",
    ["metric", "unit", "this_month", "previous_month", "change"],
    r.kpis.map((k) => [k.label, k.unit === "pct" ? "fraction" : k.unit === "usd" ? "USD" : "count", k.current, k.previous, k.change]),
  );
  section("Highlights", ["text"], r.highlights.map((h) => [h]));
  section("Daily", ["day", "signups", "conversions", "scans", "ai_spend_usd"], r.daily.map((d) => [d.day, d.signups, d.conversions, d.scans, d.aiSpendUsd]));
  section(
    "MRR movements",
    ["month", "starting_mrr", "new_mrr", "reactivated_mrr", "expansion_mrr", "contraction_mrr", "churned_mrr", "ending_mrr", "ending_subscribers"],
    r.mrrMovements.map((m) => [m.month.slice(0, 7), m.startingMrr, m.newMrr, m.reactivatedMrr, m.expansionMrr, m.contractionMrr, m.churnedMrr, m.endingMrr, m.endingSubscribers]),
  );
  section("Funnel (this month's sign-ups)", ["step", "users", "step_rate", "overall_rate", "median_seconds_from_previous"], r.funnel.steps.map((s) => [s.label, s.count, s.stepRate, s.overallRate, s.medianSeconds]));
  section("Retention (this month's sign-ups)", ["day", "eligible", "retained", "rate"], r.retention.days.map((d) => [`D${d.day}`, d.eligible, d.retained, d.rate]));
  section(
    "Weekly cohorts",
    ["cohort_week", "size", ...Array.from({ length: 9 }, (_, i) => `week_${i}`)],
    r.retention.cohorts.map((c) => [c.week, c.size, ...c.cells.slice(0, 9).map((x) => x?.rate ?? null)]),
  );
  const u = r.unitEconomics;
  section("Unit economics", ["metric", "value"], [
    ["AI cost (USD)", u.aiCostUsd],
    ["Scans", u.scans],
    ["Active users", u.activeUsers],
    ["Paying users", u.payingUsers],
    ["Net revenue (USD)", u.netRevenueUsd],
    ["AI cost per active user", u.costPerActiveUser],
    ["AI cost per scan", u.costPerScan],
    ["Revenue per active user", u.revenuePerActiveUser],
    ["Revenue per paying user", u.revenuePerPayingUser],
    ["Gross margin", u.grossMargin],
    ["Margin per active user", u.marginPerActiveUser],
    ["Users whose AI cost exceeds their revenue", u.unprofitableUsers],
  ]);
  section("AI cost by feature", ["feature", "cost_usd", "requests", "share"], u.byFeature.map((f) => [f.feature, f.costUsd, f.requests, f.share]));
  section(
    "Top channels",
    ["source", "signups", "trials", "paid", "revenue_usd", "spend_usd", "cac_usd", "payback_months"],
    r.channels.map((c) => [c.source, c.signups, c.trials, c.paid, c.revenueUsd, c.spendUsd, c.cac, c.paybackMonths]),
  );
  return { headers: ["Point & Eat business report", r.month.title, `generated ${r.generatedAt}`], rows };
}
