import "server-only";
import { opsIntegrations } from "../../env";
import { createAdminClient } from "../../supabase/server";
import { getMrrMovements, getRevenueSummary } from "../billing/metrics";
import { getAttribution, getDailySeries, getFunnel, getKpiSummary, getRetention, getUnitEconomics } from "../metrics";
import { buildCohorts, buildFunnel, dayRetention } from "../metrics/math";
import { listReportMonths, monthsAgo, type ReportMonth, type ReportMonthListItem } from "./report-month";
import { buildHighlights, buildReportKpis, type MonthlyReport } from "./report-shape";

/** Monthly business report data (calendar month in UTC vs the month before). Caller checks the role. */
export async function buildMonthlyReport(m: ReportMonth, now = new Date()): Promise<MonthlyReport> {
  // ops_mrr_movements always ends at the current month: fetch enough months back, keep the 12 ending at m.
  const back = monthsAgo(m.key, now);
  const want = Math.min(36, back + 12);
  const [kpis, revenue, daily, movements, funnel, retention, unit, attribution] = await Promise.all([
    getKpiSummary(m),
    getRevenueSummary(m).catch(() => null),
    getDailySeries(m.start, m.end),
    getMrrMovements(want).catch(() => []),
    getFunnel(m),
    getRetention(m, "app_opened", 12),
    getUnitEconomics(m, 1),
    getAttribution(m),
  ]);
  const mrrMovements = movements.filter((x) => x.month.slice(0, 7) <= m.key).slice(-12);
  const kpiRows = buildReportKpis(kpis, revenue);
  const channels = [...attribution.bySource].sort((a, b) => b.signups - a.signups || b.paid - a.paid).slice(0, 10);
  const cohorts = buildCohorts(retention.cohorts)
    .filter((c) => c.week < m.end.slice(0, 10))
    .slice(0, 6)
    .map((c) => ({ ...c, cells: c.cells.slice(0, 9) }));
  const r = revenue?.hasData ? revenue.current : null;
  return {
    month: { key: m.key, title: m.title, label: m.label, start: m.start, end: m.end, prevStart: m.prevStart, prevEnd: m.prevEnd, prevKey: m.prevKey, isCurrent: m.isCurrent },
    generatedAt: new Date().toISOString(),
    revenueConfigured: opsIntegrations.revenuecat,
    revenueHasData: Boolean(revenue?.hasData),
    kpis: kpiRows,
    highlights: buildHighlights(kpiRows, channels, { isCurrent: m.isCurrent }),
    daily,
    mrrMovements,
    funnel: { cohort: funnel.cohort, steps: buildFunnel(funnel.steps, { inOrder: false, includeInstall: funnel.installTracked }) },
    retention: {
      signups: retention.summary.cohort,
      days: retention.summary.days.filter((d) => [1, 7, 30].includes(d.day)).map((d) => ({ ...d, rate: dayRetention(d) })),
      cohorts,
    },
    unitEconomics: {
      aiCostUsd: unit.aiCostUsd,
      scans: unit.scans,
      activeUsers: unit.activeUsers,
      payingUsers: unit.payingUsers,
      netRevenueUsd: unit.netRevenueUsd,
      costPerActiveUser: unit.costPerActiveUser,
      costPerScan: unit.costPerScan,
      revenuePerActiveUser: unit.revenuePerActiveUser,
      revenuePerPayingUser: unit.revenuePerPayingUser,
      grossMargin: unit.grossMargin,
      marginPerActiveUser: unit.marginPerActiveUser,
      byFeature: unit.byFeature,
      unprofitableUsers: unit.losersTotal,
    },
    revenue: r
      ? { arpu: r.arpu, ltv: r.ltv, ltvFormula: r.ltvFormula, refunds: r.refunds, refundsUsd: r.refundsUsd, refundRate: r.refundRate, arr: r.arr, subscribers: r.subscribers }
      : null,
    channels,
  };
}

export interface ReportListEntry extends ReportMonthListItem {
  /** null when the month is older than the daily series window (400 days). */
  signups: number | null;
  conversions: number | null;
  endingMrr: number | null;
}

/** Months with a report, newest first, with cheap headline numbers (two queries in total). */
export async function listReports(now = new Date()): Promise<ReportListEntry[]> {
  const admin = createAdminClient();
  const { data: first } = await admin.from("profiles").select("created_at").order("created_at", { ascending: true }).limit(1).maybeSingle();
  const months = listReportMonths((first?.created_at as string | undefined) ?? null, now, 36);
  const oldest = months[months.length - 1];
  // ops_daily_series is capped at 400 days; months that start before the window show "—".
  const windowStart = Math.max(Date.parse(`${oldest.key}-01T00:00:00Z`), now.getTime() - 399 * 86_400_000);
  const [daily, movements] = await Promise.all([
    getDailySeries(new Date(windowStart).toISOString(), now.toISOString()).catch(() => []),
    getMrrMovements(months.length).catch(() => []),
  ]);
  const byMonth = new Map<string, { signups: number; conversions: number }>();
  for (const d of daily) {
    const k = d.day.slice(0, 7);
    const cur = byMonth.get(k) ?? { signups: 0, conversions: 0 };
    cur.signups += d.signups;
    cur.conversions += d.conversions;
    byMonth.set(k, cur);
  }
  const mrr = new Map(movements.map((x) => [x.month.slice(0, 7), x.endingMrr]));
  return months.map((m) => {
    const covered = Date.parse(`${m.key}-01T00:00:00Z`) >= windowStart;
    return {
      ...m,
      signups: covered ? (byMonth.get(m.key)?.signups ?? 0) : null,
      conversions: covered ? (byMonth.get(m.key)?.conversions ?? 0) : null,
      endingMrr: mrr.get(m.key) ?? null,
    };
  });
}
