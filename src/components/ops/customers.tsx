"use client";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button, Tag, cn } from "@/components/ui/primitives";

/** Shared bits for the Users, User 360, Segments and Support pages. */

const PLAN_LABEL: Record<string, string> = { trial: "Trial", monthly: "Monthly", annual: "Annual", comp: "Comp" };

export function PlanTag({ plan }: { plan: string | null | undefined }) {
  if (!plan) return <span className="text-fg-subtle">—</span>;
  const tone = plan === "trial" ? "neutral" : plan === "comp" ? "primary" : "success";
  return <Tag tone={tone}>{PLAN_LABEL[plan] ?? plan}</Tag>;
}

const SUB_LABEL: Record<string, string> = {
  trialing: "Store trial",
  active: "Active",
  in_grace: "Grace period",
  billing_issue: "Billing issue",
  cancelled_pending: "Cancelled (until period end)",
  expired: "Expired",
  refunded: "Refunded",
  paused: "Paused",
};

export function SubStatusTag({ status }: { status: string | null | undefined }) {
  if (!status) return <span className="text-fg-subtle">—</span>;
  const tone = status === "active" || status === "trialing" ? "success" : status === "billing_issue" || status === "in_grace" || status === "cancelled_pending" ? "warning" : "neutral";
  return <Tag tone={tone}>{SUB_LABEL[status] ?? status}</Tag>;
}

export const SUBSCRIPTION_STATUS_OPTIONS = Object.entries(SUB_LABEL).map(([value, label]) => ({ value, label }));

export function Pager({ page, total, limit, onPage }: { page: number; total: number; limit: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (total <= limit) return null;
  return (
    <nav aria-label="Pagination" className="mt-3 flex items-center justify-end gap-2 text-sm">
      <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <span className="text-fg-muted">
        Page {page} of {pages}
      </span>
      <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </nav>
  );
}

export interface ServerColumn<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  /** Server sort key; omit for unsortable columns. */
  sort?: string;
  align?: "left" | "right";
}

/** Table whose sorting happens on the server (the caller refetches on sort change). */
export function ServerTable<T>({
  rows,
  columns,
  rowKey,
  sort,
  dir,
  onSort,
  onRowClick,
  empty,
}: {
  rows: T[];
  columns: ServerColumn<T>[];
  rowKey: (r: T) => string;
  sort?: string;
  dir?: "asc" | "desc";
  onSort?: (key: string, dir: "asc" | "desc") => void;
  onRowClick?: (r: T) => void;
  empty: ReactNode;
}) {
  if (!rows.length) return <div className="px-4 py-10 text-center text-sm text-fg-muted">{empty}</div>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-fg-muted">
            {columns.map((c) => {
              const active = c.sort && c.sort === sort;
              return (
                <th
                  key={c.key}
                  scope="col"
                  className={cn("whitespace-nowrap px-3 py-2 font-medium", c.align === "right" && "text-right")}
                  aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}
                >
                  {c.sort && onSort ? (
                    <button type="button" className="inline-flex items-center gap-1 hover:text-fg" onClick={() => onSort(c.sort!, active && dir === "desc" ? "asc" : "desc")}>
                      {c.header}
                      {active && (dir === "asc" ? <ChevronUp className="h-3 w-3" aria-hidden /> : <ChevronDown className="h-3 w-3" aria-hidden />)}
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={rowKey(r)}
              className={cn("border-b border-line/60 last:border-0", onRowClick && "cursor-pointer hover:bg-muted/60")}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              onKeyDown={onRowClick ? (e) => e.key === "Enter" && onRowClick(r) : undefined}
              tabIndex={onRowClick ? 0 : undefined}
            >
              {columns.map((c) => (
                <td key={c.key} className={cn("px-3 py-2.5 align-middle", c.align === "right" && "text-right tabular-nums")}>
                  {c.render(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Debounce a changing value (search boxes, live segment previews). */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
