"use client";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOps, useOpsQuery } from "@/components/ops/context";
import { DataTable, EmptyNote, ErrorNote, OpsPageHeader, Panel } from "@/components/ops/ui";
import { Skeleton, Tag } from "@/components/ui/primitives";
import { describeRule, type RuleGroup } from "@/lib/ops/conditions";
import { fmtDate, fmtNum } from "@/lib/ops/format";

interface SegmentRow {
  id: string;
  name: string;
  description: string | null;
  rules: RuleGroup;
  seed_key: string | null;
  member_count: number | null;
  count_error: string | null;
  updated_at: string;
}

export default function SegmentsPage() {
  const router = useRouter();
  const { isOwner } = useOps();
  const q = useOpsQuery<{ segments: SegmentRow[] }>(["segments"], "/api/ops/segments");
  const names = Object.fromEntries((q.data?.segments ?? []).map((s) => [s.id, s.name]));

  return (
    <>
      <OpsPageHeader
        title="Segments"
        description="Saved groups of users defined by rules over user facts and events. Counts are live. Use them to filter the users list, broadcasts and automations."
        actions={
          isOwner ? (
            <Link href="/segments/new" className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3 text-sm font-semibold text-on-primary hover:bg-primary-deep">
              <Plus className="h-4 w-4" aria-hidden /> New segment
            </Link>
          ) : undefined
        }
      />
      {q.error && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}
      <Panel bodyClassName="p-0">
        {q.isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : !q.data?.segments.length ? (
          <div className="p-4">
            <EmptyNote title="No segments yet" body={isOwner ? "Create one with “New segment”, or run the customers migration to add the starter segments." : "An owner can create segments."} />
          </div>
        ) : (
          <DataTable
            rows={q.data.segments}
            rowKey={(s) => s.id}
            onRowClick={(s) => router.push(`/segments/${s.id}`)}
            initialSort={{ key: "name", dir: "asc" }}
            columns={[
              {
                key: "name",
                header: "Segment",
                sortValue: (s) => s.name.toLowerCase(),
                render: (s) => (
                  <div className="min-w-0 max-w-xl">
                    <div className="font-medium">
                      {s.name} {s.seed_key && <Tag className="ml-1">starter</Tag>}
                    </div>
                    <div className="truncate text-xs text-fg-muted">{s.description || describeRule(s.rules, names)}</div>
                  </div>
                ),
              },
              {
                key: "member_count",
                header: "Members",
                align: "right",
                sortValue: (s) => s.member_count ?? -1,
                render: (s) =>
                  s.count_error ? (
                    <span className="text-xs text-danger" title={s.count_error}>
                      rule error
                    </span>
                  ) : (
                    <Link href={`/users?segment=${s.id}`} className="font-semibold hover:text-primary" onClick={(e) => e.stopPropagation()}>
                      {fmtNum(s.member_count)}
                    </Link>
                  ),
              },
              { key: "updated_at", header: "Updated", render: (s) => <span className="whitespace-nowrap text-fg-muted">{fmtDate(s.updated_at)}</span> },
            ]}
          />
        )}
      </Panel>
      <p className="mt-2 text-xs text-fg-subtle">Counts use user facts, refreshed about every 10 minutes.</p>
    </>
  );
}
