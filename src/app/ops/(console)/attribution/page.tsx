"use client";
import Link from "next/link";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CHART_COLORS, chartAxis, chartGrid, chartTooltip, CsvButton, DataTable, EmptyNote, ErrorNote, OpsPageHeader, Panel, Tabs, type Column } from "@/components/ops/ui";
import { rangeQuery, useOps, useRangeQuery } from "@/components/ops/context";
import { Skeleton } from "@/components/ui/primitives";
import type { AttributionResult, BreakdownRow, SourceRow } from "@/lib/ops/metrics";
import { fmtNum, fmtPct, fmtUsd } from "@/lib/ops/format";

const conv = (paid: number, signups: number) => (signups ? fmtPct(paid / signups) : "—");

const sourceColumns: Column<SourceRow>[] = [
  { key: "source", header: "Source", render: (r) => <span className="font-medium">{r.source}</span> },
  { key: "signups", header: "Sign-ups", align: "right", render: (r) => fmtNum(r.signups) },
  { key: "trials", header: "Activated", align: "right", render: (r) => fmtNum(r.trials) },
  { key: "paid", header: "Paid", align: "right", render: (r) => fmtNum(r.paid) },
  { key: "rate", header: "Paid %", align: "right", sortValue: (r) => (r.signups ? r.paid / r.signups : 0), render: (r) => conv(r.paid, r.signups) },
  { key: "revenueUsd", header: "Revenue", align: "right", render: (r) => fmtUsd(r.revenueUsd) },
  { key: "spendUsd", header: "Spend", align: "right", render: (r) => (r.spendUsd ? fmtUsd(r.spendUsd) : "—") },
  { key: "costPerSignup", header: "Cost / sign-up", align: "right", render: (r) => fmtUsd(r.costPerSignup) },
  { key: "cac", header: "CAC", align: "right", render: (r) => fmtUsd(r.cac) },
  { key: "paybackMonths", header: "Payback", align: "right", render: (r) => (r.paybackMonths === null ? "—" : `${fmtNum(r.paybackMonths, 1)} mo`) },
];

function breakdownColumns(first: Column<BreakdownRow>[]): Column<BreakdownRow>[] {
  return [
    ...first,
    { key: "signups", header: "Sign-ups", align: "right", render: (r) => fmtNum(r.signups) },
    { key: "trials", header: "Activated", align: "right", render: (r) => fmtNum(r.trials) },
    { key: "paid", header: "Paid", align: "right", render: (r) => fmtNum(r.paid) },
    { key: "rate", header: "Paid %", align: "right", sortValue: (r) => (r.signups ? r.paid / r.signups : 0), render: (r) => conv(r.paid, r.signups) },
    { key: "revenueUsd", header: "Revenue", align: "right", render: (r) => fmtUsd(r.revenueUsd) },
  ];
}

const campaignColumns = breakdownColumns([
  { key: "source", header: "Source", render: (r) => <span className="font-medium">{r.source}</span> },
  { key: "medium", header: "Medium" },
  { key: "campaign", header: "Campaign" },
]);
const landingColumns = breakdownColumns([{ key: "key", header: "Landing page", render: (r) => <code className="text-xs">{r.key}</code> }]);
const blogColumns = breakdownColumns([
  {
    key: "key",
    header: "Blog post",
    render: (r) => (
      <a href={`https://pointandeat.com/blog/${r.key}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
        {r.key}
      </a>
    ),
  },
]);

type View = "campaign" | "landing" | "blog";

export default function AttributionPage() {
  const { range, isOwner } = useOps();
  const [view, setView] = useState<View>("campaign");
  const q = useRangeQuery<AttributionResult>("attribution", "/api/ops/metrics/attribution");
  const d = q.data;
  const onlyUnattributed = d && d.bySource.every((s) => s.source === "unattributed");

  return (
    <div>
      <OpsPageHeader
        title="Attribution"
        description="Where sign-ups in this period first came from (first touch on pointandeat.com), and what they're worth. Activated = made at least one scan."
        actions={
          <>
            {isOwner && (
              <Link href="/spend" className="inline-flex h-9 items-center rounded-xl border border-line bg-card px-3 text-sm font-semibold hover:bg-muted">
                Marketing spend
              </Link>
            )}
            <CsvButton href={`/api/ops/metrics/attribution?${rangeQuery(range)}`} />
          </>
        }
      />
      {q.isError && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}

      {onlyUnattributed && (
        <div className="mb-4">
          <EmptyNote
            title="No attributed sign-ups yet"
            body="pointandeat.com remembers each visitor's first UTM tags, referrer and landing page in a first-party cookie, and the app copies it when they sign up. Sign-ups from before this was live show as “unattributed”."
          />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-5">
        <Panel title="Sign-ups and paid by source" className="lg:col-span-2">
          {q.isLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : !d?.bySource.length ? (
            <EmptyNote title="No sign-ups in this period" />
          ) : (
            <div className="h-64" role="img" aria-label="Sign-ups and paid users by source">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d.bySource.slice(0, 8)} layout="vertical" margin={{ top: 0, right: 8, bottom: 0, left: 8 }}>
                  <CartesianGrid {...chartGrid} horizontal={false} vertical />
                  <XAxis type="number" allowDecimals={false} {...chartAxis} />
                  <YAxis type="category" dataKey="source" width={100} {...chartAxis} />
                  <Tooltip {...chartTooltip} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="signups" name="Sign-ups" fill={CHART_COLORS[0]} radius={[0, 4, 4, 0]} maxBarSize={14} />
                  <Bar dataKey="paid" name="Paid" fill={CHART_COLORS[1]} radius={[0, 4, 4, 0]} maxBarSize={14} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel
          title="Channels, CAC and payback"
          description={`CAC = spend ÷ paid users. Payback = CAC ÷ monthly revenue per paying user after the ${fmtPct(d?.storeFee ?? 0.15, 0)} store fee. Spend comes from Marketing spend; channel names match the source.`}
          className="lg:col-span-3"
          bodyClassName="p-0"
        >
          {q.isLoading ? (
            <div className="p-4">
              <Skeleton className="h-64 w-full" />
            </div>
          ) : (
            <DataTable rows={d?.bySource ?? []} columns={sourceColumns} rowKey={(r) => r.source} initialSort={{ key: "signups", dir: "desc" }} dense empty="No sign-ups in this period." />
          )}
          {d && d.unmatchedSpend.length > 0 && (
            <p className="border-t border-line px-4 py-2 text-xs text-fg-muted">
              Spend with no matching sign-ups: {d.unmatchedSpend.map((s) => `${s.channel} (${fmtUsd(s.amountUsd)})`).join(", ")}.
            </p>
          )}
          {d && d.totalSpendUsd === 0 && <p className="border-t border-line px-4 py-2 text-xs text-fg-muted">No marketing spend entered for these dates, so CAC can&apos;t be worked out yet.</p>}
        </Panel>
      </div>

      <Panel className="mt-4" bodyClassName="pt-2">
        <Tabs<View>
          value={view}
          onChange={setView}
          tabs={[
            { value: "campaign", label: "Source / medium / campaign" },
            { value: "landing", label: "Landing page" },
            { value: "blog", label: "Blog post" },
          ]}
        />
        {q.isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : view === "campaign" ? (
          <DataTable rows={d?.byCampaign ?? []} columns={campaignColumns} rowKey={(r) => r.key} dense empty="No sign-ups in this period." />
        ) : view === "landing" ? (
          <DataTable rows={d?.byLanding ?? []} columns={landingColumns} rowKey={(r) => r.key} dense empty="No sign-ups in this period." />
        ) : (
          <DataTable rows={d?.byBlog ?? []} columns={blogColumns} rowKey={(r) => r.key} dense empty="No sign-ups that first landed on a blog post in this period." />
        )}
      </Panel>
    </div>
  );
}
