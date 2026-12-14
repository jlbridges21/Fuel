"use client";
import { ArrowLeft, ArrowRight, Download, Printer } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import { useOps, useOpsQuery } from "@/components/ops/context";
import { CHART_COLORS, chartAxis, chartGrid, chartTooltip, EmptyNote, ErrorNote, NotConfigured } from "@/components/ops/ui";
import { Button, cn, Skeleton } from "@/components/ui/primitives";
import { fmtDuration, heatAlpha } from "@/lib/ops/metrics/math";
import { fmtKpi, fmtKpiChange, type MonthlyReport, type ReportKpi } from "@/lib/ops/digests/report-shape";
import { fmtDate, fmtNum, fmtPct, fmtUsd } from "@/lib/ops/format";

/** Fixed chart size: fits A4 and Letter portrait (≈180 mm) and the 760 px report column. */
const CHART_W = 680;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Print rules. The admin shell (sidebar <aside>, sticky <header>, left padding)
 * belongs to another file, so it's hidden here only while this page is mounted
 * (scoped with :has on the page root class).
 */
const PRINT_CSS = `
@media print {
  @page { size: auto; margin: 12mm; }
  :root, .dark {
    --bg: #ffffff; --bg-elevated: #ffffff; --card: #ffffff; --card-muted: #f4f6fa; --border: #dfe5ee;
    --text: #0f172a; --text-muted: #475569; --text-subtle: #64748b; color-scheme: light;
  }
  html, body { background: #ffffff !important; }
  body:has(.ops-report) aside,
  body:has(.ops-report) header,
  body:has(.ops-report) [data-sonner-toaster] { display: none !important; }
  body:has(.ops-report) .lg\\:pl-60 { padding-left: 0 !important; }
  body:has(.ops-report) main { max-width: none !important; padding: 0 !important; margin: 0 !important; }
  body:has(.ops-report) .min-h-dvh { background: #ffffff !important; min-height: 0 !important; }
  .ops-report { max-width: none !important; margin: 0 !important; color: #0f172a; }
  .ops-report .report-section { break-inside: avoid; page-break-inside: avoid; box-shadow: none !important; }
  .ops-report .report-page-break { break-before: page; page-break-before: always; }
  .ops-report .report-chart { overflow: visible !important; }
  .ops-report .report-chart svg { max-width: 100%; height: auto; }
  .ops-report a { color: inherit; text-decoration: none; }
  .ops-report * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
`;

const monthShort = (m: string) => new Date(`${m.slice(0, 7)}-01T00:00:00Z`).toLocaleString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
const shiftMonth = (key: string, by: number) => {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
const thisMonthKey = () => new Date().toISOString().slice(0, 7);

export default function MonthlyReportPage() {
  const params = useParams<{ month: string }>();
  const month = String(params?.month ?? "");
  const valid = MONTH_RE.test(month);
  const { isOwner } = useOps();
  const q = useOpsQuery<{ report: MonthlyReport }>(["report", month], valid ? `/api/ops/reports/${month}` : null);
  const r = q.data?.report;
  const title = r ? r.month.title : valid ? new Date(`${month}-15T00:00:00Z`).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }) : month;

  return (
    <div className="ops-report mx-auto max-w-[760px]">
      <style>{PRINT_CSS}</style>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/reports" className="inline-flex items-center gap-1 text-sm text-fg-muted hover:text-fg">
          <ArrowLeft className="h-4 w-4" aria-hidden /> All reports
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {valid && (
            <Link href={`/reports/${shiftMonth(month, -1)}`} className="inline-flex h-9 items-center gap-1 rounded-xl border border-line bg-card px-3 text-sm font-semibold hover:bg-muted">
              <ArrowLeft className="h-4 w-4" aria-hidden /> Previous month
            </Link>
          )}
          {valid && month < thisMonthKey() && (
            <Link href={`/reports/${shiftMonth(month, 1)}`} className="inline-flex h-9 items-center gap-1 rounded-xl border border-line bg-card px-3 text-sm font-semibold hover:bg-muted">
              Next month <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          )}
          {isOwner && valid && (
            <a href={`/api/ops/reports/${month}?format=csv`} download className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-sm font-semibold hover:bg-muted">
              <Download className="h-4 w-4" aria-hidden /> CSV
            </a>
          )}
          <Button size="sm" onClick={() => window.print()} disabled={!r}>
            <Printer className="h-4 w-4" aria-hidden /> Print / Save as PDF
          </Button>
        </div>
      </div>

      <div className="mb-6 border-b border-line pb-4">
        <div className="text-xs font-semibold uppercase tracking-wide text-primary">Business report</div>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight">Point &amp; Eat — {title} business report</h1>
        {r && (
          <p className="mt-1 text-sm text-fg-muted">
            {fmtDate(r.month.start)} – {fmtDate(new Date(new Date(r.month.end).getTime() - 1).toISOString())} (UTC)
            {r.month.isCurrent ? " · month to date" : ""} · compared with {monthShort(r.month.prevKey)} · generated {fmtDate(r.generatedAt, true)}
          </p>
        )}
      </div>

      {!valid && <ErrorNote error={new Error("That isn't a valid month. Use the format YYYY-MM, e.g. /reports/2026-11.")} />}
      {q.isError && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}
      {q.isLoading && <ReportSkeleton />}
      {r && <ReportBody r={r} />}
    </div>
  );
}

function ReportSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading report">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {Array.from({ length: 9 }, (_, i) => (
          <Skeleton key={i} className="h-20" />
        ))}
      </div>
      <Skeleton className="h-64" />
      <Skeleton className="h-64" />
    </div>
  );
}

function Section({ title, description, children, className }: { title: string; description?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("report-section mb-5 rounded-2xl border border-line bg-card p-4 shadow-[var(--shadow)]", className)}>
      <h2 className="text-base font-semibold">{title}</h2>
      {description && <p className="mt-0.5 text-xs text-fg-muted">{description}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Tile({ k }: { k: ReportKpi }) {
  const change = fmtKpiChange(k);
  const good = k.change === null || Math.abs(k.change) < 0.0005 ? null : k.change > 0 === k.goodWhenUp;
  return (
    <Link href={k.path} className="block rounded-xl border border-line bg-card p-3 hover:bg-muted/50">
      <div className="text-xs font-medium text-fg-muted">{k.label}</div>
      <div className="mt-0.5 text-xl font-semibold tabular-nums tracking-tight">{fmtKpi(k.unit, k.current)}</div>
      <div className={cn("mt-0.5 text-xs", good === null ? "text-fg-subtle" : good ? "text-success" : "text-danger")}>
        {change ? `${change} vs ${fmtKpi(k.unit, k.previous)}` : "no prior data"}
      </div>
    </Link>
  );
}

function Chart({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="report-chart overflow-x-auto" role="img" aria-label={label}>
      {children}
    </div>
  );
}

function ReportBody({ r }: { r: MonthlyReport }) {
  const daily = r.daily.map((d) => ({ day: String(Number(d.day.slice(8, 10))), "Sign-ups": d.signups, "New paying": d.conversions }));
  const hasDaily = r.daily.some((d) => d.signups > 0 || d.conversions > 0);
  const mrr = r.mrrMovements.map((m) => ({
    month: monthShort(m.month),
    New: m.newMrr,
    Reactivated: m.reactivatedMrr,
    Expansion: m.expansionMrr,
    Contraction: -m.contractionMrr,
    Churned: -m.churnedMrr,
    "Ending MRR": m.endingMrr,
  }));
  const hasMrr = r.mrrMovements.some((m) => m.endingMrr > 0 || m.startingMrr > 0 || m.churnedMrr > 0);
  const funnel = r.funnel.steps.map((s) => ({ step: s.label, Users: s.count }));
  const u = r.unitEconomics;
  const usd = (n: number | null | undefined) => fmtUsd(n, { cents: true });

  return (
    <>
      {!r.revenueConfigured && (
        <div className="print:hidden">
          <NotConfigured what="RevenueCat webhook" env="REVENUECAT_WEBHOOK_AUTH">
            Revenue, MRR and churn stay at zero until purchases arrive from RevenueCat.
          </NotConfigured>
        </div>
      )}

      <section className="report-section mb-5" aria-label="Key numbers">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {r.kpis.map((k) => (
            <Tile key={k.key} k={k} />
          ))}
        </div>
      </section>

      <Section title="Highlights" description="Generated from the biggest month-over-month changes.">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {r.highlights.map((h, i) => (
            <li key={i}>{h}</li>
          ))}
        </ul>
      </Section>

      <Section title="Daily sign-ups vs new paying customers" description="UTC days. New paying = the customer's first payment.">
        {hasDaily ? (
          <Chart label="Bar chart of daily sign-ups with a line of new paying customers">
            <ComposedChart width={CHART_W} height={240} data={daily} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid {...chartGrid} />
              <XAxis dataKey="day" {...chartAxis} interval="preserveStartEnd" />
              <YAxis {...chartAxis} allowDecimals={false} />
              <Tooltip {...chartTooltip} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="Sign-ups" fill={CHART_COLORS[0]} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              <Line dataKey="New paying" stroke={CHART_COLORS[1]} strokeWidth={2} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </Chart>
        ) : (
          <EmptyNote title="No sign-ups or payments this month" />
        )}
      </Section>

      <Section title="MRR movements" description="12 months ending this month. Bars above zero add MRR, below zero remove it; the line is MRR at month end.">
        {hasMrr ? (
          <>
            <Chart label="MRR waterfall by month">
              <ComposedChart width={CHART_W} height={260} data={mrr} stackOffset="sign" margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
                <CartesianGrid {...chartGrid} />
                <XAxis dataKey="month" {...chartAxis} />
                <YAxis {...chartAxis} tickFormatter={(v: number) => fmtUsd(v, { compact: true })} />
                <Tooltip {...chartTooltip} formatter={(v) => usd(Math.abs(Number(v)))} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <ReferenceLine y={0} stroke="var(--border)" />
                <Bar dataKey="New" stackId="m" fill={CHART_COLORS[0]} isAnimationActive={false} />
                <Bar dataKey="Reactivated" stackId="m" fill={CHART_COLORS[5]} isAnimationActive={false} />
                <Bar dataKey="Expansion" stackId="m" fill={CHART_COLORS[1]} isAnimationActive={false} />
                <Bar dataKey="Contraction" stackId="m" fill={CHART_COLORS[2]} isAnimationActive={false} />
                <Bar dataKey="Churned" stackId="m" fill={CHART_COLORS[3]} isAnimationActive={false} />
                <Line dataKey="Ending MRR" stroke={CHART_COLORS[4]} strokeWidth={2} dot={false} isAnimationActive={false} />
              </ComposedChart>
            </Chart>
            {r.revenue && (
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <Fact label="ARR" value={usd(r.revenue.arr)} />
                <Fact label="ARPU (MRR ÷ subscribers)" value={usd(r.revenue.arpu)} />
                <Fact label="LTV" value={usd(r.revenue.ltv)} hint={r.revenue.ltvFormula} />
                <Fact label="Refunds" value={`${fmtNum(r.revenue.refunds)} · ${usd(r.revenue.refundsUsd)}`} hint={r.revenue.refundRate !== null ? `${fmtPct(r.revenue.refundRate)} of payments` : undefined} />
              </dl>
            )}
          </>
        ) : (
          <EmptyNote title="No subscription revenue yet" body="MRR movements appear once RevenueCat sends production purchases." />
        )}
      </Section>

      <Section className="report-page-break" title="Activation funnel" description={`${fmtNum(r.funnel.cohort)} people signed up this month; how far they got (ever reached).`}>
        {r.funnel.cohort > 0 ? (
          <>
            <Chart label="Funnel bar chart">
              <BarChart width={CHART_W} height={Math.max(160, funnel.length * 30)} data={funnel} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }}>
                <CartesianGrid {...chartGrid} horizontal={false} vertical />
                <XAxis type="number" {...chartAxis} allowDecimals={false} />
                <YAxis type="category" dataKey="step" {...chartAxis} width={150} />
                <Tooltip {...chartTooltip} />
                <Bar dataKey="Users" fill={CHART_COLORS[0]} radius={[0, 4, 4, 0]} isAnimationActive={false} />
              </BarChart>
            </Chart>
            <table className="mt-3 w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-fg-muted">
                  <th scope="col" className="py-1.5 font-medium">Step</th>
                  <th scope="col" className="py-1.5 text-right font-medium">Users</th>
                  <th scope="col" className="py-1.5 text-right font-medium">Of previous</th>
                  <th scope="col" className="py-1.5 text-right font-medium">Of sign-ups</th>
                  <th scope="col" className="py-1.5 text-right font-medium">Median time</th>
                </tr>
              </thead>
              <tbody>
                {r.funnel.steps.map((s) => (
                  <tr key={s.key} className="border-b border-line last:border-0">
                    <td className="py-1.5">{s.label}</td>
                    <td className="py-1.5 text-right tabular-nums">{fmtNum(s.count)}</td>
                    <td className="py-1.5 text-right tabular-nums">{fmtPct(s.stepRate)}</td>
                    <td className="py-1.5 text-right tabular-nums">{fmtPct(s.overallRate)}</td>
                    <td className="py-1.5 text-right tabular-nums">{fmtDuration(s.medianSeconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <EmptyNote title="Nobody signed up this month" />
        )}
      </Section>

      <Section title="Retention snapshot" description="Based on app opens. D1/D7/D30 for this month's sign-ups (only people signed up long enough ago count); weekly cohorts below.">
        <dl className="grid grid-cols-3 gap-3 text-sm">
          {[1, 7, 30].map((day) => {
            const d = r.retention.days.find((x) => x.day === day);
            return <Fact key={day} label={`Day ${day}`} value={fmtPct(d?.rate ?? null)} hint={d && d.eligible > 0 ? `${fmtNum(d.retained)} of ${fmtNum(d.eligible)}` : "not enough time yet"} />;
          })}
        </dl>
        {r.retention.cohorts.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-fg-muted">
                  <th scope="col" className="py-1 pr-2 font-medium">Week of</th>
                  <th scope="col" className="py-1 pr-2 text-right font-medium">Users</th>
                  {Array.from({ length: 9 }, (_, i) => (
                    <th key={i} scope="col" className="px-1 py-1 text-center font-medium">
                      W{i}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.retention.cohorts.map((c) => (
                  <tr key={c.week}>
                    <td className="py-0.5 pr-2 whitespace-nowrap">{fmtDate(`${c.week}T12:00:00Z`)}</td>
                    <td className="py-0.5 pr-2 text-right tabular-nums">{fmtNum(c.size)}</td>
                    {c.cells.map((cell, i) => (
                      <td key={i} className="px-0.5 py-0.5">
                        <div
                          className="rounded px-1 py-1 text-center tabular-nums"
                          style={cell ? { background: `rgb(0 102 245 / ${heatAlpha(cell.rate)})`, color: (cell.rate ?? 0) > 0.45 ? "#fff" : undefined } : undefined}
                        >
                          {cell ? fmtPct(cell.rate, 0) : ""}
                        </div>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-3 text-xs text-fg-muted">No weekly cohorts yet.</p>
        )}
      </Section>

      <Section className="report-page-break" title="Unit economics" description="AI cost vs revenue for the month. Gross margin = (net revenue − AI cost) ÷ net revenue.">
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <Fact label="AI cost" value={usd(u.aiCostUsd)} />
          <Fact label="Cost per scan" value={usd(u.costPerScan)} hint={`${fmtNum(u.scans)} scans`} />
          <Fact label="Cost per active user" value={usd(u.costPerActiveUser)} hint={`${fmtNum(u.activeUsers)} active`} />
          <Fact label="Gross margin" value={fmtPct(u.grossMargin)} />
          <Fact label="Net revenue" value={usd(u.netRevenueUsd)} />
          <Fact label="Revenue per paying user" value={usd(u.revenuePerPayingUser)} hint={`${fmtNum(u.payingUsers)} paying`} />
          <Fact label="Margin per active user" value={usd(u.marginPerActiveUser)} />
          <Fact label="Users costing more than they pay" value={fmtNum(u.unprofitableUsers)} />
        </dl>
        {u.byFeature.length > 0 && (
          <table className="mt-4 w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-fg-muted">
                <th scope="col" className="py-1.5 font-medium">AI feature</th>
                <th scope="col" className="py-1.5 text-right font-medium">Requests</th>
                <th scope="col" className="py-1.5 text-right font-medium">Cost</th>
                <th scope="col" className="py-1.5 text-right font-medium">Share</th>
              </tr>
            </thead>
            <tbody>
              {u.byFeature.map((f) => (
                <tr key={f.feature} className="border-b border-line last:border-0">
                  <td className="py-1.5">{f.feature}</td>
                  <td className="py-1.5 text-right tabular-nums">{fmtNum(f.requests)}</td>
                  <td className="py-1.5 text-right tabular-nums">{usd(f.costUsd)}</td>
                  <td className="py-1.5 text-right tabular-nums">{fmtPct(f.share)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title="Top channels" description="First-touch source of this month's sign-ups. CAC uses marketing spend entered under Marketing spend.">
        {r.channels.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-fg-muted">
                  <th scope="col" className="py-1.5 font-medium">Source</th>
                  <th scope="col" className="py-1.5 text-right font-medium">Sign-ups</th>
                  <th scope="col" className="py-1.5 text-right font-medium">Paid</th>
                  <th scope="col" className="py-1.5 text-right font-medium">Revenue</th>
                  <th scope="col" className="py-1.5 text-right font-medium">Spend</th>
                  <th scope="col" className="py-1.5 text-right font-medium">CAC</th>
                </tr>
              </thead>
              <tbody>
                {r.channels.map((c) => (
                  <tr key={c.source} className="border-b border-line last:border-0">
                    <td className="py-1.5">{c.source}</td>
                    <td className="py-1.5 text-right tabular-nums">{fmtNum(c.signups)}</td>
                    <td className="py-1.5 text-right tabular-nums">{fmtNum(c.paid)}</td>
                    <td className="py-1.5 text-right tabular-nums">{usd(c.revenueUsd)}</td>
                    <td className="py-1.5 text-right tabular-nums">{c.spendUsd > 0 ? usd(c.spendUsd) : "—"}</td>
                    <td className="py-1.5 text-right tabular-nums">{usd(c.cac)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyNote title="No attributed sign-ups this month" />
        )}
      </Section>

      <p className="mt-2 text-xs text-fg-subtle">
        Money in USD. Revenue from production App Store / Google Play purchases via RevenueCat, net of store fees and refunds. Aggregates only — no individual health data.
      </p>
    </>
  );
}

function Fact({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-xl bg-muted/60 p-2.5">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="mt-0.5 font-semibold tabular-nums">{value}</dd>
      {hint && <dd className="mt-0.5 text-[11px] leading-tight text-fg-subtle">{hint}</dd>}
    </div>
  );
}
