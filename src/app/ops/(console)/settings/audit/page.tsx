"use client";
import Link from "next/link";
import { useState } from "react";
import { useOpsQuery } from "@/components/ops/context";
import { CsvButton, DataTable, ErrorNote, OpsPageHeader, OwnerOnly, Panel } from "@/components/ops/ui";
import { Button, Input, Skeleton, Tag } from "@/components/ui/primitives";
import { fmtDate } from "@/lib/ops/format";

interface Row {
  id: number;
  created_at: string;
  actor_id: string | null;
  actor_email: string | null;
  actor_role: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  reason: string | null;
  ip: string | null;
  before: unknown;
  after: unknown;
}

export default function AuditLogPage() {
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Row | null>(null);
  const params = new URLSearchParams({ page: String(page), limit: "50" });
  if (q.trim()) params.set("q", q.trim());
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const qs = params.toString();
  const res = useOpsQuery<{ rows: Row[]; total: number }>(["audit", qs], `/api/ops/audit?${qs}`);
  const pages = Math.max(1, Math.ceil((res.data?.total ?? 0) / 50));
  const exportParams = new URLSearchParams(params);
  exportParams.delete("page");
  exportParams.delete("limit");

  return (
    <OwnerOnly what="the audit log">
      <OpsPageHeader title="Audit log" description="Every change made in the admin: plan changes, trial extensions, automations, broadcasts, settings and exports." actions={<CsvButton href={`/api/ops/audit?${exportParams.toString()}`} />} />
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <Input aria-label="Search" placeholder="Search actor, action, target or reason" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="h-9 max-w-xs rounded-xl text-sm" />
        <Input aria-label="From date" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} className="h-9 w-auto rounded-xl text-sm" />
        <Input aria-label="To date" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} className="h-9 w-auto rounded-xl text-sm" />
      </div>
      {res.error && <ErrorNote error={res.error} onRetry={() => res.refetch()} />}
      <Panel bodyClassName="p-0">
        {res.isLoading ? (
          <Skeleton className="m-4 h-64" />
        ) : (
          <DataTable
            rows={res.data?.rows ?? []}
            rowKey={(r) => String(r.id)}
            onRowClick={setOpen}
            empty="No admin actions recorded yet."
            columns={[
              { key: "created_at", header: "When", render: (r) => <span className="whitespace-nowrap">{fmtDate(r.created_at, true)}</span> },
              { key: "actor_email", header: "Who", render: (r) => (<span>{r.actor_email ?? "—"} {r.actor_role && <Tag className="ml-1">{r.actor_role}</Tag>}</span>) },
              { key: "action", header: "Action", render: (r) => <code className="text-xs">{r.action}</code> },
              {
                key: "target_id",
                header: "Target",
                render: (r) => (r.target_type === "user" && r.target_id ? <Link className="text-primary hover:underline" href={`/users/${r.target_id}`} onClick={(e) => e.stopPropagation()}>{r.target_id.slice(0, 8)}…</Link> : <span className="text-fg-muted">{[r.target_type, r.target_id?.slice(0, 12)].filter(Boolean).join(" ") || "—"}</span>),
              },
              { key: "reason", header: "Reason", render: (r) => <span className="text-fg-muted">{r.reason ?? ""}</span> },
            ]}
          />
        )}
      </Panel>
      {pages > 1 && (
        <div className="mt-3 flex items-center justify-end gap-2 text-sm">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <span className="text-fg-muted">Page {page} of {pages}</span>
          <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={() => setOpen(null)}>
          <aside className="h-full w-full max-w-lg overflow-y-auto border-l border-line bg-card p-5" onClick={(e) => e.stopPropagation()} aria-label="Audit entry">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">{open.action}</h2>
              <Button size="sm" variant="ghost" onClick={() => setOpen(null)}>Close</Button>
            </div>
            <dl className="mt-3 space-y-2 text-sm">
              <div><dt className="text-xs text-fg-muted">When</dt><dd>{fmtDate(open.created_at, true)}</dd></div>
              <div><dt className="text-xs text-fg-muted">Who</dt><dd>{open.actor_email} ({open.actor_role}) · IP {open.ip ?? "—"}</dd></div>
              <div><dt className="text-xs text-fg-muted">Target</dt><dd>{open.target_type} {open.target_id}</dd></div>
              {open.reason && <div><dt className="text-xs text-fg-muted">Reason</dt><dd>{open.reason}</dd></div>}
            </dl>
            <h3 className="mt-4 text-xs font-semibold text-fg-muted">Before</h3>
            <pre className="mt-1 max-h-64 overflow-auto rounded-xl bg-muted p-3 text-xs">{JSON.stringify(open.before, null, 2)}</pre>
            <h3 className="mt-4 text-xs font-semibold text-fg-muted">After</h3>
            <pre className="mt-1 max-h-64 overflow-auto rounded-xl bg-muted p-3 text-xs">{JSON.stringify(open.after, null, 2)}</pre>
          </aside>
        </div>
      )}
    </OwnerOnly>
  );
}
