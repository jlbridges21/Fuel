"use client";
import { AlertTriangle, ArrowDown, ArrowUp, ChevronDown, ChevronUp, Download, Info, Lock, Minus, X } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Button, Input, Skeleton, cn } from "@/components/ui/primitives";
import { fmtPct } from "@/lib/ops/format";
import { useOps } from "./context";

/** Page title row for admin pages. */
export function OpsPageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-bold tracking-tight">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-sm text-fg-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** A bordered panel with an optional title row. */
export function Panel({ title, description, actions, children, className, bodyClassName }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <section className={cn("rounded-2xl border border-line bg-card shadow-[var(--shadow)]", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line px-4 py-3">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-fg-muted">{description}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

/** Change vs the previous period. `goodWhenUp=false` for costs/churn. */
export function Delta({ value, goodWhenUp = true }: { value: number | null | undefined; goodWhenUp?: boolean }) {
  if (value === null || value === undefined || !Number.isFinite(value)) return <span className="text-xs text-fg-subtle">no prior data</span>;
  const flat = Math.abs(value) < 0.005;
  const good = flat ? null : value > 0 === goodWhenUp;
  const Icon = flat ? Minus : value > 0 ? ArrowUp : ArrowDown;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium", good === null ? "text-fg-muted" : good ? "text-success" : "text-danger")}>
      <Icon className="h-3 w-3" aria-hidden />
      {fmtPct(Math.abs(value))}
      <span className="sr-only">{value > 0 ? "increase" : "decrease"} vs previous period</span>
    </span>
  );
}

/** KPI tile: label, value, delta vs previous period, optional hint. */
export function KpiTile({ label, value, delta, goodWhenUp = true, hint, loading }: { label: string; value: ReactNode; delta?: number | null; goodWhenUp?: boolean; hint?: ReactNode; loading?: boolean }) {
  const { compare } = useOps();
  return (
    <div className="rounded-2xl border border-line bg-card p-4 shadow-[var(--shadow)]">
      <div className="text-xs font-medium text-fg-muted">{label}</div>
      {loading ? <Skeleton className="mt-2 h-7 w-24" /> : <div className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</div>}
      <div className="mt-1 flex min-h-4 items-center gap-2">
        {compare && delta !== undefined && !loading && <Delta value={delta} goodWhenUp={goodWhenUp} />}
        {hint && <span className="truncate text-xs text-fg-subtle">{hint}</span>}
      </div>
    </div>
  );
}

export function KpiGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4", className)}>{children}</div>;
}

/** Explains missing data instead of showing an empty chart. */
export function EmptyNote({ title, body }: { title: string; body?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line px-6 py-10 text-center">
      <Info className="mb-2 h-5 w-5 text-fg-subtle" aria-hidden />
      <div className="text-sm font-medium">{title}</div>
      {body && <div className="mt-1 max-w-md text-xs text-fg-muted">{body}</div>}
    </div>
  );
}

/** Banner for an integration that has no API key yet. */
export function NotConfigured({ what, env, children }: { what: string; env: string | string[]; children?: ReactNode }) {
  const vars = Array.isArray(env) ? env : [env];
  return (
    <div role="status" className="mb-4 flex gap-3 rounded-2xl border border-warning/30 bg-warning/10 p-4 text-sm">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
      <div>
        <div className="font-semibold">Not configured — {what}</div>
        <div className="mt-0.5 text-fg-muted">
          Add {vars.map((v, i) => (
            <span key={v}>
              {i > 0 && (i === vars.length - 1 ? " and " : ", ")}
              <code className="rounded bg-muted px-1 py-0.5 text-xs">{v}</code>
            </span>
          ))}{" "}
          in Vercel → Settings → Environment Variables, then redeploy. {children}
        </div>
      </div>
    </div>
  );
}

export function ErrorNote({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : "Something went wrong.";
  return (
    <div role="alert" className="flex items-center justify-between gap-3 rounded-2xl border border-danger/30 bg-danger/10 p-4 text-sm">
      <span>{msg}</span>
      {onRetry && (
        <Button size="sm" variant="outline" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

/** Shows children to owners; a short explanation to staff. */
export function OwnerOnly({ children, what = "this page" }: { children: ReactNode; what?: string }) {
  const { isOwner } = useOps();
  if (isOwner) return <>{children}</>;
  return (
    <div className="flex flex-col items-center rounded-2xl border border-line bg-card px-6 py-16 text-center">
      <Lock className="mb-3 h-6 w-6 text-fg-subtle" aria-hidden />
      <div className="font-semibold">Owners only</div>
      <p className="mt-1 max-w-sm text-sm text-fg-muted">Only owners can open {what}. Ask an owner if you need access.</p>
    </div>
  );
}

/** Owner-only CSV download link for an endpoint that supports ?format=csv. */
export function CsvButton({ href, label = "Export CSV" }: { href: string; label?: string }) {
  const { isOwner } = useOps();
  if (!isOwner) return null;
  const url = `${href}${href.includes("?") ? "&" : "?"}format=csv`;
  return (
    <a href={url} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-sm font-semibold hover:bg-muted" download>
      <Download className="h-4 w-4" aria-hidden />
      {label}
    </a>
  );
}

export interface Column<T> {
  key: string;
  header: string;
  render?: (row: T) => ReactNode;
  /** Value used for sorting (defaults to row[key]). */
  sortValue?: (row: T) => string | number | null | undefined;
  align?: "left" | "right";
  className?: string;
}

/** Sortable table. Data is already loaded (server pages large lists). */
export function DataTable<T>({ rows, columns, rowKey, onRowClick, empty = "Nothing here yet.", initialSort, dense }: { rows: T[]; columns: Column<T>[]; rowKey: (r: T) => string; onRowClick?: (r: T) => void; empty?: ReactNode; initialSort?: { key: string; dir: "asc" | "desc" }; dense?: boolean }) {
  const [sort, setSort] = useState(initialSort ?? null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    const get = col?.sortValue ?? ((r: T) => (r as Record<string, unknown>)[sort.key] as string | number | null | undefined);
    return [...rows].sort((a, b) => {
      const va = get(a);
      const vb = get(b);
      if (va === vb) return 0;
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      const cmp = va < vb ? -1 : 1;
      return sort.dir === "asc" ? cmp : -cmp;
    });
  }, [rows, columns, sort]);
  if (!rows.length) return <div className="px-2 py-8 text-center text-sm text-fg-muted">{empty}</div>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-fg-muted">
            {columns.map((c) => {
              const active = sort?.key === c.key;
              return (
                <th key={c.key} scope="col" className={cn("whitespace-nowrap px-3 py-2 font-medium", c.align === "right" && "text-right", c.className)} aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : undefined}>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 hover:text-fg"
                    onClick={() => setSort(active && sort!.dir === "desc" ? { key: c.key, dir: "asc" } : { key: c.key, dir: "desc" })}
                  >
                    {c.header}
                    {active && (sort!.dir === "asc" ? <ChevronUp className="h-3 w-3" aria-hidden /> : <ChevronDown className="h-3 w-3" aria-hidden />)}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr
              key={rowKey(r)}
              className={cn("border-b border-line/60 last:border-0", onRowClick && "cursor-pointer hover:bg-muted/60")}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              onKeyDown={onRowClick ? (e) => e.key === "Enter" && onRowClick(r) : undefined}
              tabIndex={onRowClick ? 0 : undefined}
            >
              {columns.map((c) => (
                <td key={c.key} className={cn("px-3 align-middle", dense ? "py-1.5" : "py-2.5", c.align === "right" && "text-right tabular-nums", c.className)}>
                  {c.render ? c.render(r) : String((r as Record<string, unknown>)[c.key] ?? "—")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Confirmation dialog for destructive or sending actions. With `typed`, the
 * user must type that exact word (e.g. the recipient count) to confirm.
 */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel = "Confirm",
  danger,
  typed,
  reason,
  loading,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  typed?: string;
  /** Ask for a reason (stored in the audit log). */
  reason?: boolean;
  loading?: boolean;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [why, setWhy] = useState("");
  if (!open) return null;
  const blocked = (typed !== undefined && text.trim() !== typed) || (reason && !why.trim());
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="ops-confirm-title" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="w-full max-w-md rounded-2xl border border-line bg-card p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <h2 id="ops-confirm-title" className="text-lg font-semibold">
            {title}
          </h2>
          <button type="button" onClick={onClose} className="rounded-full p-1 hover:bg-muted" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        {body && <div className="mt-2 text-sm text-fg-muted">{body}</div>}
        {reason && (
          <label className="mt-4 block text-sm">
            <span className="font-medium">Reason (saved in the audit log)</span>
            <Input className="mt-1" value={why} onChange={(e) => setWhy(e.target.value)} maxLength={500} autoFocus />
          </label>
        )}
        {typed !== undefined && (
          <label className="mt-4 block text-sm">
            <span className="font-medium">
              Type <code className="rounded bg-muted px-1">{typed}</code> to confirm
            </span>
            <Input className="mt-1" value={text} onChange={(e) => setText(e.target.value)} autoFocus={!reason} />
          </label>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            size="sm"
            loading={loading}
            disabled={blocked}
            onClick={() => {
              onConfirm(why.trim());
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Small labelled stat used inside panels. */
export function Stat({ label, value, className }: { label: string; value: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <div className="text-xs text-fg-muted">{label}</div>
      <div className="mt-0.5 font-semibold tabular-nums">{value}</div>
    </div>
  );
}

/** Tabs bar (controlled). */
export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: Array<{ value: T; label: ReactNode }> }) {
  return (
    <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          type="button"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium", value === t.value ? "border-primary text-fg" : "border-transparent text-fg-muted hover:text-fg")}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Shared chart palette (works in light and dark). */
export const CHART_COLORS = ["#0066f5", "#17c29b", "#ffb020", "#ff6b4a", "#8b5cf6", "#0ea5e9", "#64748b"];
export const chartAxis = { stroke: "var(--text-subtle)", fontSize: 11, tickLine: false, axisLine: false } as const;
export const chartGrid = { stroke: "var(--border)", strokeDasharray: "3 3", vertical: false } as const;
export const chartTooltip = {
  contentStyle: { background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, fontSize: 12, color: "var(--text)" },
  labelStyle: { color: "var(--text-muted)" },
} as const;
