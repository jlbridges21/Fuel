"use client";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CHART_COLORS, chartAxis, chartGrid, chartTooltip, CsvButton, DataTable, EmptyNote, ErrorNote, KpiGrid, KpiTile, OpsPageHeader, Panel, type Column } from "@/components/ops/ui";
import { rangeQuery, useOps, useRangeQuery } from "@/components/ops/context";
import { Skeleton, Tag } from "@/components/ui/primitives";
import type { UnitEconomics } from "@/lib/ops/metrics";
import { fmtNum, fmtPct, fmtUsd } from "@/lib/ops/format";

const FEATURE_LABEL: Record<string, string> = {
  photo: "Photo scans",
  label: "Label scans",
  text: "Text & voice",
  correction: "Corrections",
  transcription: "Transcription",
  coach: "Coach",
  weekly_summary: "Weekly summaries",
  run_screenshot: "Workout screenshots",
  other: "Other",
};

const usd4 = (n: number | null | undefined) => (n === null || n === undefined ? "—" : n < 0.01 && n > 0 ? `$${n.toFixed(4)}` : fmtUsd(n, { cents: true }));

type Loser = UnitEconomics["losers"][number];
const columns: Column<Loser>[] = [
  {
    key: "email",
    header: "User",
    render: (r) => (
      <Link href={`/users/${r.userId}`} className="font-medium text-primary hover:underline" onClick={(e) => e.stopPropagation()}>
        {r.email}
      </Link>
    ),
  },
  { key: "plan", header: "Plan", render: (r) => <Tag tone={r.plan === "trial" ? "neutral" : "primary"}>{r.plan}</Tag> },
  { key: "costUsd", header: "AI cost", align: "right", render: (r) => usd4(r.costUsd) },
  { key: "revenueUsd", header: "Net revenue", align: "right", render: (r) => fmtUsd(r.revenueUsd, { cents: true }) },
  { key: "gap", header: "Gap", align: "right", sortValue: (r) => r.costUsd - r.revenueUsd, render: (r) => <span className="text-danger">{usd4(r.costUsd - r.revenueUsd)}</span> },
];

export default function UnitEconomicsPage() {
  const { range } = useOps();
  const q = useRangeQuery<UnitEconomics>("unit-economics", "/api/ops/metrics/unit-economics");
  const d = q.data;
  const loading = q.isLoading;

  return (
    <div>
      <OpsPageHeader
        title="Unit economics"
        description="What AI costs per user and per scan, against the revenue people bring in. Revenue is net of store fees."
        actions={<CsvButton href={`/api/ops/metrics/unit-economics?${rangeQuery(range)}`} label="Export users" />}
      />
      {q.isError && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}

      {d && d.netRevenueUsd === 0 && (
        <div className="mb-4">
          <EmptyNote title="No revenue yet" body="RevenueCat sends data once the App Store build is live. Until then every user with AI use shows a cost with no revenue." />
        </div>
      )}

      <KpiGrid>
        <KpiTile label="AI cost" value={fmtUsd(d?.aiCostUsd, { cents: true })} hint={d ? `${fmtNum(d.usersWithAiUse)} users used AI` : undefined} loading={loading} />
        <KpiTile label="Cost per scan" value={usd4(d?.costPerScan)} hint={d ? `${fmtNum(d.scans)} scans` : undefined} loading={loading} />
        <KpiTile label="AI cost per active user" value={usd4(d?.costPerActiveUser)} hint={d ? `${fmtNum(d.activeUsers)} active users` : undefined} loading={loading} />
        <KpiTile label="Net revenue" value={fmtUsd(d?.netRevenueUsd, { cents: true })} hint={d ? `gross ${fmtUsd(d.grossRevenueUsd)}` : undefined} loading={loading} />
        <KpiTile label="Revenue per active user" value={usd4(d?.revenuePerActiveUser)} loading={loading} />
        <KpiTile label="Revenue per paying user" value={usd4(d?.revenuePerPayingUser)} hint={d ? `${fmtNum(d.payingUsers)} paying now` : undefined} loading={loading} />
        <KpiTile label="Gross margin" value={fmtPct(d?.grossMargin)} hint="(net revenue − AI cost) ÷ net revenue" loading={loading} />
        <KpiTile label="Margin per active user" value={usd4(d?.marginPerActiveUser)} loading={loading} />
      </KpiGrid>

      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        <Panel title="AI cost by feature" className="lg:col-span-2">
          {loading ? (
            <Skeleton className="h-60 w-full" />
          ) : !d?.byFeature.length ? (
            <EmptyNote title="No AI use in this period" />
          ) : (
            <>
              <div className="h-48" role="img" aria-label="AI cost by feature">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={d.byFeature.map((f) => ({ ...f, name: FEATURE_LABEL[f.feature] ?? f.feature }))} layout="vertical" margin={{ top: 0, right: 8, bottom: 0, left: 8 }}>
                    <CartesianGrid {...chartGrid} horizontal={false} vertical />
                    <XAxis type="number" tickFormatter={(v: number) => fmtUsd(v)} {...chartAxis} />
                    <YAxis type="category" dataKey="name" width={110} {...chartAxis} />
                    <Tooltip {...chartTooltip} formatter={(v) => usd4(Number(v))} />
                    <Bar dataKey="costUsd" name="AI cost" fill={CHART_COLORS[0]} radius={[0, 4, 4, 0]} maxBarSize={16} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <table className="mt-3 w-full text-sm">
                <caption className="sr-only">AI cost by feature</caption>
                <thead>
                  <tr className="text-left text-xs text-fg-muted">
                    <th scope="col" className="py-1 font-medium">
                      Feature
                    </th>
                    <th scope="col" className="py-1 text-right font-medium">
                      Requests
                    </th>
                    <th scope="col" className="py-1 text-right font-medium">
                      Cost
                    </th>
                    <th scope="col" className="py-1 text-right font-medium">
                      Share
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.byFeature.map((f) => (
                    <tr key={f.feature} className="border-t border-line/60">
                      <td className="py-1.5">{FEATURE_LABEL[f.feature] ?? f.feature}</td>
                      <td className="py-1.5 text-right tabular-nums">{fmtNum(f.requests)}</td>
                      <td className="py-1.5 text-right tabular-nums">{usd4(f.costUsd)}</td>
                      <td className="py-1.5 text-right tabular-nums">{fmtPct(f.share)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </Panel>

        <Panel
          title="Users costing more than they pay"
          description={d ? `${fmtNum(d.losersTotal)} users whose AI cost in this period is higher than their net revenue${d.losersTotal > d.losers.length ? ` (top ${d.losers.length} shown)` : ""}.` : undefined}
          className="lg:col-span-3"
          bodyClassName="p-0"
        >
          {loading ? (
            <div className="p-4">
              <Skeleton className="h-60 w-full" />
            </div>
          ) : (
            <DataTable rows={d?.losers ?? []} columns={columns} rowKey={(r) => r.userId} initialSort={{ key: "gap", dir: "desc" }} dense empty="Nobody costs more than they pay in this period." />
          )}
        </Panel>
      </div>
    </div>
  );
}
