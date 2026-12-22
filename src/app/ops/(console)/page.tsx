"use client";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CHART_COLORS, chartAxis, chartGrid, chartTooltip, CsvButton, EmptyNote, ErrorNote, KpiGrid, KpiTile, OpsPageHeader, Panel } from "@/components/ops/ui";
import { rangeQuery, useOps, useRangeQuery } from "@/components/ops/context";
import { Skeleton, cn } from "@/components/ui/primitives";
import type { DailyPoint, KpiSummary } from "@/lib/ops/metrics";
import { fmtNum, fmtPct, fmtUsd } from "@/lib/ops/format";

interface OverviewData {
  kpis: KpiSummary;
  daily: DailyPoint[];
}

const shortDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export default function OverviewPage() {
  const { range } = useOps();
  const q = useRangeQuery<OverviewData>("overview", "/api/ops/metrics/overview");
  const k = q.data?.kpis;
  const loading = q.isLoading;
  const noRevenue = k && k.payingSubscribers.current === 0 && k.netRevenueUsd.current === 0;
  const csvHref = `/api/ops/metrics/overview?${rangeQuery(range)}`;

  return (
    <div>
      <OpsPageHeader
        title="Overview"
        description={k ? `${k.range.label}. Changes compare with the period before.` : "How Point & Eat is doing."}
        actions={<CsvButton href={csvHref} />}
      />
      {q.isError && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}

      <h2 className="mb-2 mt-2 text-xs font-semibold uppercase tracking-wide text-fg-subtle">Growth</h2>
      <KpiGrid>
        <KpiTile label="Total users" value={fmtNum(k?.totalUsers.current)} delta={k?.totalUsers.change} loading={loading} />
        <KpiTile label="New sign-ups" value={fmtNum(k?.newSignups.current)} delta={k?.newSignups.change} loading={loading} />
        <KpiTile label="Active trials" value={fmtNum(k?.activeTrials.current)} hint="right now, scans left" loading={loading} />
        <KpiTile label="Trial → paid" value={fmtPct(k?.trialToPaid.current)} delta={k?.trialToPaid.change} hint="of this period's sign-ups" loading={loading} />
      </KpiGrid>

      <h2 className="mb-2 mt-6 text-xs font-semibold uppercase tracking-wide text-fg-subtle">Revenue</h2>
      {noRevenue && (
        <div className="mb-3">
          <EmptyNote title="No revenue yet" body="RevenueCat sends subscription data once the App Store build is live. Revenue tiles will fill in automatically." />
        </div>
      )}
      <KpiGrid>
        <KpiTile label="Paying subscribers" value={fmtNum(k?.payingSubscribers.current)} delta={k?.payingSubscribers.change} loading={loading} />
        <KpiTile label="MRR" value={fmtUsd(k?.mrrUsd.current)} delta={k?.mrrUsd.change} hint="annual ÷ 12" loading={loading} />
        <KpiTile label="Net revenue" value={fmtUsd(k?.netRevenueUsd.current)} delta={k?.netRevenueUsd.change} hint="after store fees" loading={loading} />
        <KpiTile
          label="Churn"
          value={fmtNum(k?.churnedSubscribers.current)}
          delta={k?.churnedSubscribers.change}
          goodWhenUp={false}
          hint={k?.churnRate.current !== null && k?.churnRate.current !== undefined ? `${fmtPct(k.churnRate.current)} of subscribers` : "subscriptions ended"}
          loading={loading}
        />
        <KpiTile label="Gross margin" value={fmtPct(k?.grossMargin.current)} delta={k?.grossMargin.change} hint="net revenue − AI cost" loading={loading} />
      </KpiGrid>

      <h2 className="mb-2 mt-6 text-xs font-semibold uppercase tracking-wide text-fg-subtle">Engagement & costs</h2>
      <KpiGrid>
        <KpiTile label="DAU / WAU / MAU" value={k ? `${fmtNum(k.dau.current)} / ${fmtNum(k.wau.current)} / ${fmtNum(k.mau.current)}` : "—"} delta={k?.mau.change} hint="change is MAU" loading={loading} />
        <KpiTile label="Scans" value={fmtNum(k?.scans.current)} delta={k?.scans.change} hint="successful AI scans" loading={loading} />
        <KpiTile label="AI spend" value={fmtUsd(k?.aiSpendUsd.current)} delta={k?.aiSpendUsd.change} goodWhenUp={false} loading={loading} />
        <KpiTile
          label="Emails sent"
          value={fmtNum(k?.emailsSent.current)}
          delta={k?.emailsSent.change}
          hint={k?.emailOpenRate.current !== null && k?.emailOpenRate.current !== undefined ? `${fmtPct(k.emailOpenRate.current)} opened` : "no opens yet"}
          loading={loading}
        />
        <KpiTile label="Open support tickets" value={fmtNum(k?.openSupportTickets.current)} hint="unread or read, not resolved" loading={loading} />
      </KpiGrid>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Panel title="Sign-ups vs paid conversions" description="Last 30 days (UTC), by day." className="lg:col-span-2">
          {loading ? (
            <Skeleton className="h-64 w-full" />
          ) : !q.data?.daily.some((d) => d.signups || d.conversions) ? (
            <EmptyNote title="No sign-ups in the last 30 days" body="New accounts and first payments will show here day by day." />
          ) : (
            <div className="h-64" role="img" aria-label="Daily sign-ups and paid conversions for the last 30 days">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={q.data.daily} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
                  <CartesianGrid {...chartGrid} />
                  <XAxis dataKey="day" tickFormatter={shortDay} {...chartAxis} minTickGap={24} />
                  <YAxis allowDecimals={false} {...chartAxis} />
                  <Tooltip {...chartTooltip} labelFormatter={(l) => shortDay(String(l))} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="signups" name="Sign-ups" fill={CHART_COLORS[0]} radius={[4, 4, 0, 0]} maxBarSize={18} />
                  <Line dataKey="conversions" name="Paid conversions" stroke={CHART_COLORS[1]} strokeWidth={2} dot={false} type="monotone" />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel title="AI spend this month" description="Everyone together. Passing the alert level warns you; it never pauses AI.">
            {loading || !k ? <Skeleton className="h-16 w-full" /> : <SpendBar spent={k.aiSpendMonthToDateUsd} alertAt={k.aiAlertUsd} />}
          </Panel>
          <Panel title="Top sources" description="First touch of this period's sign-ups.">
            {loading ? (
              <Skeleton className="h-24 w-full" />
            ) : !k?.topSources.length ? (
              <p className="text-sm text-fg-muted">No sign-ups in this period.</p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {k.topSources.map((s) => (
                  <li key={s.source} className="flex justify-between gap-2">
                    <span className="truncate">{s.source}</span>
                    <span className="tabular-nums text-fg-muted">
                      {fmtNum(s.signups)} sign-ups · {fmtNum(s.paid)} paid
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      <nav aria-label="Dashboards" className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { href: "/funnel", label: "Funnel", body: "Where trial users drop off" },
          { href: "/retention", label: "Retention", body: "Cohorts, DAU/MAU, feature mix" },
          { href: "/unit-economics", label: "Unit economics", body: "AI cost vs revenue per user" },
          { href: "/attribution", label: "Attribution", body: "Channels, campaigns, CAC" },
        ].map((l) => (
          <Link key={l.href} href={l.href} className="group rounded-2xl border border-line bg-card p-4 hover:bg-muted">
            <div className="flex items-center justify-between font-semibold">
              {l.label}
              <ArrowRight className="h-4 w-4 text-fg-subtle transition group-hover:translate-x-0.5" aria-hidden />
            </div>
            <div className="mt-0.5 text-xs text-fg-muted">{l.body}</div>
          </Link>
        ))}
      </nav>
    </div>
  );
}

function SpendBar({ spent, alertAt }: { spent: number; alertAt: number }) {
  const pct = alertAt > 0 ? spent / alertAt : 0;
  const tone = pct >= 1 ? "bg-warning" : "bg-primary";
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-2xl font-semibold tabular-nums">{fmtUsd(spent)}</span>
        <span className="text-fg-muted">alert at {fmtUsd(alertAt)}</span>
      </div>
      <div
        className="mt-2 h-2.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label="AI spend vs alert level"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(Math.min(pct, 1) * 100)}
      >
        <div className={cn("h-full rounded-full", tone)} style={{ width: `${Math.min(pct, 1) * 100}%` }} />
      </div>
      <div className="mt-1 text-xs text-fg-muted">{fmtPct(pct)} of the alert level</div>
    </div>
  );
}
