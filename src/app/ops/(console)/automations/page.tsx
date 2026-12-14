"use client";
import { useQueryClient } from "@tanstack/react-query";
import { Copy, Pause, Play, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { useRangeQuery } from "@/components/ops/context";
import { FlowStatusPill, type FlowStatus } from "@/components/ops/flow/status";
import { ConfirmDialog, DataTable, EmptyNote, ErrorNote, OpsPageHeader, OwnerOnly, Panel } from "@/components/ops/ui";
import { Button, Field, Input, Skeleton, Tag } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { fmtDate, fmtNum, fmtPct, safeDiv } from "@/lib/ops/format";

interface FlowRow {
  id: string;
  name: string;
  description: string | null;
  status: FlowStatus;
  seed_key: string | null;
  trigger_summary: string;
  published: { id: string; version: number; published_at: string } | null;
  unpublished_changes: boolean;
  active: number;
  entered: number;
  goal_met: number;
  entered_total: number;
  goal_met_total: number;
  messages_sent: number;
}

export default function AutomationsPage() {
  return (
    <OwnerOnly what="automations">
      <AutomationsList />
    </OwnerOnly>
  );
}

function AutomationsList() {
  const router = useRouter();
  const qc = useQueryClient();
  const q = useRangeQuery<{ flows: FlowRow[]; range: { label: string } }>("automations", "/api/ops/automations");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<FlowRow | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: ["ops", "automations"] });

  async function create() {
    setBusy("create");
    try {
      const r = await api<{ flow: { id: string } }>("/api/ops/automations", { method: "POST", json: { name } });
      toast.success("Flow created");
      router.push(`/automations/${r.flow.id}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function setStatus(f: FlowRow, status: "active" | "paused") {
    setBusy(f.id);
    try {
      await api(`/api/ops/automations/${f.id}/status`, { method: "POST", json: { status } });
      toast.success(status === "active" ? `${f.name} is live` : `${f.name} paused`);
      setConfirm(null);
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function duplicate(f: FlowRow) {
    setBusy(f.id);
    try {
      const r = await api<{ flow: { id: string } }>(`/api/ops/automations/${f.id}/duplicate`, { method: "POST" });
      toast.success("Duplicated as a draft");
      router.push(`/automations/${r.flow.id}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const label = q.data?.range.label ?? "Range";

  return (
    <>
      <OpsPageHeader
        title="Automations"
        description="Email and push journeys that run on their own once active. Nothing sends until you activate a flow — the starter flows begin paused."
        actions={
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" aria-hidden /> New flow
          </Button>
        }
      />
      {q.error && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}
      <Panel bodyClassName="p-0">
        {q.isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 7 }).map((_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : !q.data?.flows.length ? (
          <div className="p-4">
            <EmptyNote title="No flows yet" body="Run the automations migration to add the seven starter flows, or create one with “New flow”." />
          </div>
        ) : (
          <DataTable
            rows={q.data.flows.filter((f) => f.status !== "archived").concat(q.data.flows.filter((f) => f.status === "archived"))}
            rowKey={(f) => f.id}
            onRowClick={(f) => router.push(`/automations/${f.id}`)}
            columns={[
              {
                key: "name",
                header: "Flow",
                render: (f) => (
                  <div className="min-w-0">
                    <Link href={`/automations/${f.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                      {f.name}
                    </Link>
                    <div className="truncate text-xs text-fg-muted">{f.trigger_summary}</div>
                  </div>
                ),
              },
              { key: "status", header: "Status", render: (f) => <FlowStatusPill status={f.status} /> },
              { key: "active", header: "In flow now", align: "right", render: (f) => fmtNum(f.active) },
              { key: "entered", header: `Entered (${label})`, align: "right", render: (f) => fmtNum(f.entered) },
              {
                key: "goal_met",
                header: "Conversions",
                align: "right",
                sortValue: (f) => f.goal_met,
                render: (f) => (
                  <span title="Reached the flow's goal, among users who entered in the range">
                    {fmtNum(f.goal_met)} <span className="text-xs text-fg-muted">({fmtPct(safeDiv(f.goal_met, f.entered) ?? 0)})</span>
                  </span>
                ),
              },
              { key: "messages_sent", header: "Sent", align: "right", render: (f) => fmtNum(f.messages_sent) },
              {
                key: "published",
                header: "Last published",
                sortValue: (f) => f.published?.published_at ?? "",
                render: (f) =>
                  f.published ? (
                    <span className="whitespace-nowrap text-xs">
                      v{f.published.version} · {fmtDate(f.published.published_at)} {f.unpublished_changes && <Tag tone="warning">unpublished edits</Tag>}
                    </span>
                  ) : (
                    <span className="text-xs text-fg-subtle">Never</span>
                  ),
              },
              {
                key: "actions",
                header: "",
                render: (f) => (
                  <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                    {f.status === "active" ? (
                      <Button size="sm" variant="outline" loading={busy === f.id} onClick={() => setStatus(f, "paused")} aria-label={`Pause ${f.name}`}>
                        <Pause className="h-4 w-4" aria-hidden /> Pause
                      </Button>
                    ) : f.status !== "archived" ? (
                      <Button size="sm" variant="outline" disabled={!f.published} title={f.published ? undefined : "Publish the flow first"} onClick={() => setConfirm(f)} aria-label={`Activate ${f.name}`}>
                        <Play className="h-4 w-4" aria-hidden /> Activate
                      </Button>
                    ) : null}
                    <Button size="sm" variant="ghost" loading={busy === f.id} onClick={() => duplicate(f)} aria-label={`Duplicate ${f.name}`}>
                      <Copy className="h-4 w-4" aria-hidden />
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        )}
      </Panel>

      <ConfirmDialog
        open={!!confirm}
        title={`Activate “${confirm?.name ?? ""}”?`}
        body={
          <>
            This flow will start sending to real users. It runs published version v{confirm?.published?.version}
            {confirm?.unpublished_changes ? " — your newer draft edits are NOT included until you publish them." : "."}
          </>
        }
        confirmLabel="Activate"
        loading={busy === confirm?.id}
        onConfirm={() => confirm && setStatus(confirm, "active")}
        onClose={() => setConfirm(null)}
      />

      {creating && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="new-flow-title" onKeyDown={(e) => e.key === "Escape" && setCreating(false)}>
          <form
            className="w-full max-w-md rounded-2xl border border-line bg-card p-5 shadow-xl"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) create();
            }}
          >
            <h2 id="new-flow-title" className="text-lg font-semibold">
              New flow
            </h2>
            <Field label="Name" htmlFor="new-flow-name" className="mt-4">
              <Input id="new-flow-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus placeholder="e.g. Second-week check-in" />
            </Field>
            <div className="mt-5 flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setCreating(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={!name.trim()} loading={busy === "create"}>
                Create draft
              </Button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
