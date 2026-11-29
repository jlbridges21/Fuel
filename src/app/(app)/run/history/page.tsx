"use client";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { AlertOctagon, ArrowRight, Bot, ChevronDown, CircleDot, History, Layers, ShieldAlert, Undo2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { RunSubHeader } from "@/components/run/header";
import { ErrorCard, PageSkeleton } from "@/components/run/settings-fields";
import { RunEmpty } from "@/components/run/ui";
import { Button, Card, cn, Section } from "@/components/ui/primitives";
import { api, ApiError, errorMessage, haptic } from "@/lib/client/api";
import { useRefreshRun, useUnits } from "@/lib/client/run";
import { formatDistance, type Units } from "@/lib/run/units";

interface StoredChange {
  id: string;
  op?: "update" | "insert";
  before?: Record<string, unknown>;
  fields?: Record<string, unknown>;
}

interface AdjustmentRow {
  id: string;
  trigger: string;
  classification: "minor" | "major" | "safety";
  status: "applied" | "proposed" | "declined" | "undone" | string;
  title: string;
  reason: string;
  effect: string | null;
  changes: StoredChange[] | null;
  rule: string;
  algorithm_version: string | null;
  ai_involved: boolean | null;
  plan_version_before: number | null;
  plan_version_after: number | null;
  created_at: string;
  decided_at: string | null;
  undone_at: string | null;
}

interface VersionRow {
  version: number;
  reason: string | null;
  algorithm_version: string | null;
  created_at: string;
}

const CLASS: Record<string, { label: string; icon: typeof CircleDot; cls: string }> = {
  minor: { label: "Minor", icon: CircleDot, cls: "bg-muted text-fg-muted" },
  major: { label: "Major", icon: Layers, cls: "bg-primary-soft text-primary dark:text-primary-bright" },
  safety: { label: "Safety", icon: ShieldAlert, cls: "bg-danger/10 text-danger" },
};

const STATUS: Record<string, { label: string; cls: string }> = {
  applied: { label: "Applied", cls: "text-success" },
  proposed: { label: "Waiting for you", cls: "text-warning" },
  declined: { label: "Kept current plan", cls: "text-fg-subtle" },
  undone: { label: "Undone", cls: "text-fg-subtle" },
};

const FIELD_LABEL: Record<string, string> = {
  scheduled_date: "Date",
  title: "Workout",
  planned_distance_km: "Distance",
  planned_duration_min: "Duration",
  status: "Status",
  suspended: "Paused",
  type: "Type",
};
const SHOWN_FIELDS = ["scheduled_date", "title", "planned_distance_km", "planned_duration_min", "status", "suspended"];

function fmtValue(field: string, v: unknown, units: Units): string {
  if (v === null || v === undefined || v === "") return "—";
  if (field === "planned_distance_km") return formatDistance(Number(v), units);
  if (field === "planned_duration_min") return `${Math.round(Number(v))} min`;
  if (field === "scheduled_date" && typeof v === "string") return format(parseISO(v), "EEE d MMM");
  if (field === "suspended") return v ? "Yes" : "No";
  if (field === "status") return String(v) === "cancelled" ? "Removed" : String(v).charAt(0).toUpperCase() + String(v).slice(1);
  return String(v);
}

function ChangeList({ changes, units }: { changes: StoredChange[]; units: Units }) {
  return (
    <ul className="space-y-2">
      {changes.map((c, i) => {
        const before = c.before ?? {};
        const after = c.fields ?? {};
        const fields = SHOWN_FIELDS.filter((f) => f in after && JSON.stringify(after[f]) !== JSON.stringify(before[f]));
        const name = (before.title as string | undefined) ?? (after.title as string | undefined) ?? "Workout";
        const date = (before.scheduled_date as string | undefined) ?? (after.scheduled_date as string | undefined);
        return (
          <li key={`${c.id}-${i}`} className="rounded-xl bg-muted/60 p-2.5 text-xs">
            <div className="font-semibold text-fg">
              {c.op === "insert" ? "Added: " : ""}
              {name}
              {date ? <span className="font-normal text-fg-muted"> · {fmtValue("scheduled_date", date, units)}</span> : null}
            </div>
            {fields.length ? (
              <ul className="mt-1 space-y-0.5">
                {fields.map((f) => (
                  <li key={f} className="flex flex-wrap items-center gap-1 text-fg-muted">
                    <span className="w-16 shrink-0">{FIELD_LABEL[f] ?? f}</span>
                    <span className={cn(c.op !== "insert" && "line-through decoration-fg-subtle/60")}>{c.op === "insert" ? "" : fmtValue(f, before[f], units)}</span>
                    {c.op !== "insert" && <ArrowRight className="h-3 w-3" aria-label="changed to" />}
                    <span className="font-medium text-fg">{fmtValue(f, after[f], units)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-fg-muted">Workout details adjusted.</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function AdjustmentCard({ a, units, onDone }: { a: AdjustmentRow; units: Units; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<null | "approve" | "decline" | "undo">(null);
  const c = CLASS[a.classification] ?? CLASS.minor;
  const s = STATUS[a.status] ?? { label: a.status, cls: "text-fg-muted" };
  const Icon = c.icon;
  const changes = Array.isArray(a.changes) ? a.changes : [];
  const canUndo = a.status === "applied" && a.rule !== "undo" && changes.length > 0;

  const act = async (action: "approve" | "decline" | "undo") => {
    setBusy(action);
    try {
      const r = await api<{ status: string; restored?: number; skipped?: number }>(`/api/run/adjustments/${a.id}`, { method: "POST", json: { action } });
      haptic("success");
      if (action === "approve") toast.success("Change applied to your plan");
      else if (action === "decline") toast.success("Kept your current plan");
      else toast.success(r.skipped ? `Undone. ${r.skipped} workout${r.skipped === 1 ? " had" : "s had"} already changed and ${r.skipped === 1 ? "was" : "were"} left as is.` : "Change undone");
      onDone();
    } catch (e) {
      // 409s carry a clear explanation (already handled, nothing left to undo, stale plan).
      toast.error(e instanceof ApiError && e.status === 409 ? e.message : errorMessage(e));
      if (e instanceof ApiError && e.status === 409) onDone();
    }
    setBusy(null);
  };

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", c.cls)}>
          <Icon className="h-3 w-3" aria-hidden />
          {c.label}
        </span>
        <span className={cn("text-xs font-semibold", s.cls)}>{s.label}</span>
        <span className="ml-auto text-xs text-fg-subtle">{format(parseISO(a.created_at), "HH:mm")}</span>
      </div>
      <h3 className="mt-2 font-semibold">{a.title}</h3>
      {a.reason && <p className="mt-0.5 text-sm text-fg-muted">{a.reason}</p>}
      {a.effect && <p className="mt-1 text-sm">{a.effect}</p>}
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-fg-subtle">
        <span>
          Rule: {a.rule}
          {a.algorithm_version ? ` · ${a.algorithm_version}` : ""}
        </span>
        {a.plan_version_before !== null && a.plan_version_after !== null && (
          <span>
            Plan v{a.plan_version_before} → v{a.plan_version_after}
          </span>
        )}
        {a.ai_involved && (
          <span className="inline-flex items-center gap-1">
            <Bot className="h-3 w-3" aria-hidden /> AI involved
          </span>
        )}
      </div>

      {changes.length > 0 && (
        <div className="mt-3">
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex items-center gap-1 text-sm font-semibold text-primary dark:text-primary-bright">
            What changed ({changes.length})
            <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} aria-hidden />
          </button>
          {open && (
            <div className="mt-2">
              <ChangeList changes={changes} units={units} />
            </div>
          )}
        </div>
      )}

      {a.status === "proposed" && (
        <div className="mt-3 flex gap-2">
          <Button size="sm" className="flex-1" loading={busy === "approve"} disabled={Boolean(busy)} onClick={() => act("approve")}>
            Approve
          </Button>
          <Button size="sm" variant="secondary" className="flex-1" loading={busy === "decline"} disabled={Boolean(busy)} onClick={() => act("decline")}>
            Keep current plan
          </Button>
        </div>
      )}
      {canUndo && (
        <div className="mt-3">
          <Button size="sm" variant="outline" loading={busy === "undo"} onClick={() => act("undo")}>
            <Undo2 className="h-4 w-4" /> Undo
          </Button>
        </div>
      )}
    </Card>
  );
}

export default function RunHistoryPage() {
  const units = useUnits();
  const refresh = useRefreshRun();
  const q = useQuery({ queryKey: ["run", "adjustments"], queryFn: () => api<{ adjustments: AdjustmentRow[]; versions: VersionRow[] }>("/api/run/adjustments") });

  const groups: Array<{ day: string; items: AdjustmentRow[] }> = [];
  for (const a of q.data?.adjustments ?? []) {
    const day = format(parseISO(a.created_at), "yyyy-MM-dd");
    const g = groups[groups.length - 1];
    if (g && g.day === day) g.items.push(a);
    else groups.push({ day, items: [a] });
  }

  return (
    <div className="mx-auto max-w-xl pb-8">
      <RunSubHeader title="Plan changes" subtitle="Adjustment history" />
      <div className="space-y-5 px-4 pt-2">
        {q.isPending ? (
          <PageSkeleton rows={4} />
        ) : q.isError ? (
          <ErrorCard message={errorMessage(q.error)} onRetry={() => q.refetch()} />
        ) : !q.data.adjustments.length && !q.data.versions.length ? (
          <Card>
            <RunEmpty
              icon={History}
              title="No plan changes yet"
              body="When Fuel Run adjusts your plan — or you do — every change shows up here with the reason and an undo."
              action={
                <Link href="/run/adjust">
                  <Button variant="secondary">Something changed?</Button>
                </Link>
              }
            />
          </Card>
        ) : (
          <>
            {q.data.adjustments.some((a) => a.status === "proposed") && (
              <Card className="flex gap-3 border-warning/40 p-4 text-sm">
                <AlertOctagon className="h-5 w-5 shrink-0 text-warning" aria-hidden />
                <p>Some suggested changes are waiting for you. Nothing changes until you approve them.</p>
              </Card>
            )}
            {groups.length ? (
              <ol className="space-y-5">
                {groups.map((g) => (
                  <li key={g.day}>
                    <h2 className="mb-2 px-1 text-[13px] font-semibold uppercase tracking-wide text-fg-muted">{format(parseISO(g.day), "EEEE d MMMM yyyy")}</h2>
                    <div className="space-y-3 border-l-2 border-line pl-3">
                      {g.items.map((a) => (
                        <AdjustmentCard key={a.id} a={a} units={units} onDone={refresh} />
                      ))}
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <Card className="p-4 text-sm text-fg-muted">No adjustments recorded for this plan yet.</Card>
            )}

            {q.data.versions.length > 0 && (
              <Section title="Plan versions">
                <Card className="divide-y divide-line overflow-hidden">
                  {q.data.versions.map((v) => (
                    <div key={v.version} className="flex items-start gap-3 px-4 py-3">
                      <span className="flex h-8 min-w-8 shrink-0 items-center justify-center rounded-lg bg-muted px-1.5 text-xs font-bold">v{v.version}</span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm">{v.reason || "Plan updated"}</div>
                        <div className="text-xs text-fg-subtle">
                          {format(parseISO(v.created_at), "d MMM yyyy, HH:mm")}
                          {v.algorithm_version ? ` · ${v.algorithm_version}` : ""}
                        </div>
                      </div>
                    </div>
                  ))}
                </Card>
              </Section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
