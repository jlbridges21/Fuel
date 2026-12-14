"use client";
import { useMemo, useState } from "react";
import { CsvButton, EmptyNote, ErrorNote, OpsPageHeader, Panel, Stat } from "@/components/ops/ui";
import { rangeQuery, useOps, useOpsQuery, useRangeQuery } from "@/components/ops/context";
import { Field, Segmented, Select, Skeleton } from "@/components/ui/primitives";
import type { FunnelResult } from "@/lib/ops/metrics";
import { buildFunnel, fmtDuration } from "@/lib/ops/metrics/math";
import { fmtNum, fmtPct } from "@/lib/ops/format";

interface SegmentOption {
  id: string;
  name: string;
}

/** GET /api/ops/segments may return {segments: [...]} or a bare list; anything else → none. */
function segmentList(data: unknown): SegmentOption[] {
  const list = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as { segments?: unknown }).segments) ? (data as { segments: unknown[] }).segments : [];
  return list
    .filter((s): s is SegmentOption => !!s && typeof s === "object" && typeof (s as SegmentOption).id === "string" && typeof (s as SegmentOption).name === "string")
    .map((s) => ({ id: s.id, name: s.name }));
}

export default function FunnelPage() {
  const { range } = useOps();
  const [source, setSource] = useState("");
  const [segment, setSegment] = useState("");
  const [mode, setMode] = useState<"in_order" | "any">("in_order");
  const extra = { source: source || undefined, segment: segment || undefined };
  const q = useRangeQuery<FunnelResult & { segmentName: string | null }>("funnel", "/api/ops/metrics/funnel", extra);
  const segments = useOpsQuery<unknown>(["segments-list"], "/api/ops/segments", { retry: false });
  const segOptions = useMemo(() => segmentList(segments.data), [segments.data]);
  const steps = useMemo(() => (q.data ? buildFunnel(q.data.steps, { inOrder: mode === "in_order", includeInstall: q.data.installTracked }) : []), [q.data, mode]);
  const top = steps.reduce((m, s) => Math.max(m, s.count), 0);
  const paid = steps.find((s) => s.key === "paid");

  return (
    <div>
      <OpsPageHeader
        title="Funnel & activation"
        description="People who signed up in the selected period, and how far they got. Later steps can happen after the period ends."
        actions={<CsvButton href={`/api/ops/metrics/funnel?${rangeQuery(range, extra)}`} />}
      />

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Source" htmlFor="funnel-source" className="w-48">
          <Select id="funnel-source" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">All sources</option>
            {(q.data?.sources ?? []).map((s) => (
              <option key={s.source} value={s.source}>
                {s.source} ({fmtNum(s.users)})
              </option>
            ))}
            {source && !q.data?.sources.some((s) => s.source === source) && <option value={source}>{source}</option>}
          </Select>
        </Field>
        <Field label="Segment" htmlFor="funnel-segment" className="w-56" hint={segments.isError ? "Segments couldn't load." : undefined}>
          <Select id="funnel-segment" value={segment} onChange={(e) => setSegment(e.target.value)} disabled={segments.isError}>
            <option value="">Everyone</option>
            {segOptions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <div>
          <span className="mb-1.5 block text-sm font-medium" id="funnel-mode-label">
            Count
          </span>
          <div aria-labelledby="funnel-mode-label">
            <Segmented
              size="sm"
              value={mode}
              onChange={setMode}
              options={[
                { value: "in_order", label: "Every step in order" },
                { value: "any", label: "Reached at any time" },
              ]}
            />
          </div>
        </div>
      </div>

      {q.isError && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}

      <Panel
        title={q.data ? `${fmtNum(q.data.cohort)} sign-ups${q.data.segmentName ? ` in “${q.data.segmentName}”` : ""}${source ? ` from ${source}` : ""}` : "Funnel"}
        description={mode === "in_order" ? "Each step counts people who also reached every step before it." : "Each step counts everyone who ever reached it, in any order."}
      >
        {q.isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 7 }, (_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : !q.data || q.data.cohort === 0 ? (
          <EmptyNote title="No sign-ups match" body="Nobody signed up in this period with these filters. Try a longer date range or clear the filters." />
        ) : (
          <>
            <ol className="space-y-2.5">
              {steps.map((s, i) => (
                <li key={s.key} className="grid grid-cols-1 gap-1 md:grid-cols-[180px_1fr_200px] md:items-center md:gap-3">
                  <div className="text-sm font-medium">
                    <span className="mr-1.5 text-fg-subtle">{i + 1}.</span>
                    {s.label}
                  </div>
                  <div className="h-8 overflow-hidden rounded-lg bg-muted" aria-hidden>
                    <div className="flex h-full items-center rounded-lg bg-primary px-2 text-xs font-semibold text-white" style={{ width: `${top ? Math.max((s.count / top) * 100, s.count ? 2 : 0) : 0}%` }}>
                      {s.count > 0 && top && s.count / top > 0.12 ? fmtNum(s.count) : ""}
                    </div>
                  </div>
                  <div className="flex gap-4 text-xs text-fg-muted md:justify-end">
                    <span>
                      <span className="font-semibold tabular-nums text-fg">{fmtNum(s.count)}</span> users
                    </span>
                    {s.stepRate !== null && <span title="Of the previous step">{fmtPct(s.stepRate)} step</span>}
                    {s.overallRate !== null && <span title="Of all sign-ups">{fmtPct(s.overallRate)} overall</span>}
                  </div>
                  {i > 0 && (
                    <div className="text-xs text-fg-subtle md:col-start-2">
                      Median time from previous step: <span className="font-medium text-fg-muted">{fmtDuration(s.medianSeconds)}</span>
                    </div>
                  )}
                </li>
              ))}
            </ol>
            {!q.data.installTracked && (
              <p className="mt-4 text-xs text-fg-subtle">“Installed the app” appears once the native app sends install events.</p>
            )}
            {paid && paid.count === 0 && (
              <p className="mt-2 text-xs text-fg-subtle">No paid conversions yet — RevenueCat sends purchases once the App Store build is live.</p>
            )}
          </>
        )}
      </Panel>

      {q.data && q.data.cohort > 0 && paid && (
        <div className="mt-4 grid grid-cols-2 gap-4 rounded-2xl border border-line bg-card p-4 md:grid-cols-4">
          <Stat label="Sign-ups" value={fmtNum(q.data.cohort)} />
          <Stat label="Made a first scan" value={fmtPct(steps.find((s) => s.key === "first_scan")?.overallRate)} />
          <Stat label="Used all trial scans" value={fmtPct(steps.find((s) => s.key === "trial_limit_reached")?.overallRate)} />
          <Stat label="Paid" value={fmtPct(paid.overallRate)} />
        </div>
      )}
    </div>
  );
}
