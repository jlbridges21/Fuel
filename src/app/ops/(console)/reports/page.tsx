"use client";
import { Download, FileText } from "lucide-react";
import Link from "next/link";
import { useOps, useOpsQuery } from "@/components/ops/context";
import { EmptyNote, ErrorNote, OpsPageHeader, Panel } from "@/components/ops/ui";
import { Skeleton, Tag } from "@/components/ui/primitives";
import type { ReportListEntry } from "@/lib/ops/digests/report";
import { fmtNum, fmtUsd } from "@/lib/ops/format";

export default function ReportsPage() {
  const { isOwner } = useOps();
  const q = useOpsQuery<{ months: ReportListEntry[] }>(["reports"], "/api/ops/reports");
  const months = q.data?.months ?? [];

  return (
    <div>
      <OpsPageHeader
        title="Monthly business reports"
        description="A printable report for each calendar month (UTC): KPIs vs the month before, charts, MRR movements, funnel, retention, unit economics and top channels. The monthly digest email links to last month's report."
      />
      {q.isError && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}
      <Panel title="Months" description="Sign-ups and new paying customers in the month; MRR at the end of the month." bodyClassName="p-0">
        {q.isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : !months.length ? (
          <div className="p-4">
            <EmptyNote title="No months yet" body="Reports start from the month the first account was created." />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-fg-muted">
                  <th scope="col" className="px-4 py-2 font-medium">Month</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">Sign-ups</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">New paying</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">MRR (end)</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {months.map((m) => (
                  <tr key={m.key} className="border-b border-line last:border-0 hover:bg-muted/50">
                    <td className="px-4 py-2.5">
                      <Link href={`/reports/${m.key}`} className="inline-flex items-center gap-2 font-medium text-primary hover:underline">
                        <FileText className="h-4 w-4" aria-hidden />
                        {m.isCurrent ? m.title.replace(" (so far)", "") : m.title}
                      </Link>
                      {m.isCurrent && (
                        <Tag tone="primary" className="ml-2">
                          so far
                        </Tag>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{fmtNum(m.signups)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{fmtNum(m.conversions)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{fmtUsd(m.endingMrr, { cents: true })}</td>
                    <td className="px-4 py-2.5 text-right">
                      {isOwner && (
                        <a
                          href={`/api/ops/reports/${m.key}?format=csv`}
                          download
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold hover:bg-muted"
                          aria-label={`Download CSV for ${m.title}`}
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden />
                          CSV
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
