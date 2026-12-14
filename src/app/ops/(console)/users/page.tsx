"use client";
import { X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useOpsQuery } from "@/components/ops/context";
import { Pager, PlanTag, ServerTable, SubStatusTag, SUBSCRIPTION_STATUS_OPTIONS, useDebounced, type ServerColumn } from "@/components/ops/customers";
import { CsvButton, EmptyNote, ErrorNote, OpsPageHeader, Panel } from "@/components/ops/ui";
import { Button, Input, Select, Skeleton } from "@/components/ui/primitives";
import { fmtDate, fmtNum, fmtRelative, fmtUsd } from "@/lib/ops/format";

interface UserRow {
  user_id: string;
  email: string;
  display_name: string | null;
  plan: string;
  subscription_status: string | null;
  scans_used: number;
  scans_remaining: number | null;
  trial_scan_limit: number;
  created_at: string;
  last_active_at: string | null;
  mrr_usd: number;
  ltv_usd: number;
  attribution_source: string | null;
  status: string;
  role: string;
}

interface UsersResponse {
  total: number;
  page: number;
  limit: number;
  users: UserRow[];
  segment: { id: string; name: string | null } | null;
  factsRefreshedAt: string | null;
}

const FILTER_KEYS = ["q", "plan", "subscription_status", "segment", "from", "to", "source", "sort", "dir", "page"] as const;
type Filters = Partial<Record<(typeof FILTER_KEYS)[number], string>>;
const LIMIT = 50;

export default function UsersPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <UsersList />
    </Suspense>
  );
}

function UsersList() {
  const router = useRouter();
  const params = useSearchParams();
  const filters: Filters = useMemo(() => Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) ?? ""]).filter(([, v]) => v)), [params]);
  const [search, setSearch] = useState(filters.q ?? "");
  const debounced = useDebounced(search, 300);

  const set = (patch: Filters, resetPage = true) => {
    const next = new URLSearchParams();
    const merged: Filters = { ...filters, ...patch };
    if (resetPage && !("page" in patch)) delete merged.page;
    for (const [k, v] of Object.entries(merged)) if (v) next.set(k, v);
    const qs = next.toString();
    router.replace(qs ? `/users?${qs}` : "/users", { scroll: false });
  };

  useEffect(() => {
    if ((filters.q ?? "") !== debounced.trim()) set({ q: debounced.trim() });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to the debounced search text
  }, [debounced]);

  const page = Math.max(1, Number(filters.page ?? 1) || 1);
  const qs = new URLSearchParams({ ...filters, page: String(page), limit: String(LIMIT) } as Record<string, string>).toString();
  const res = useOpsQuery<UsersResponse>(["users", qs], `/api/ops/users?${qs}`, { placeholderData: (prev) => prev });
  const segments = useOpsQuery<{ segments: Array<{ id: string; name: string; member_count: number | null }> }>(["segments"], "/api/ops/segments");

  const exportQs = new URLSearchParams(filters as Record<string, string>);
  exportQs.delete("page");
  const active = FILTER_KEYS.filter((k) => !["sort", "dir", "page", "q"].includes(k) && filters[k]).length;

  const columns: ServerColumn<UserRow>[] = [
    {
      key: "email",
      header: "User",
      sort: "email",
      render: (u) => (
        <div className="min-w-0">
          <Link href={`/users/${u.user_id}`} className="block truncate font-medium hover:text-primary" onClick={(e) => e.stopPropagation()}>
            {u.email}
          </Link>
          <div className="truncate text-xs text-fg-muted">
            {u.display_name ?? "No name"}
            {u.status === "disabled" && <span className="ml-1 text-danger">· disabled</span>}
            {u.role !== "user" && <span className="ml-1 text-primary">· {u.role === "super_admin" ? "owner" : u.role}</span>}
          </div>
        </div>
      ),
    },
    { key: "plan", header: "Plan", sort: "plan", render: (u) => <PlanTag plan={u.plan} /> },
    { key: "subscription_status", header: "Subscription", sort: "subscription_status", render: (u) => <SubStatusTag status={u.subscription_status} /> },
    {
      key: "scans_used",
      header: "Scans",
      sort: "scans_used",
      align: "right",
      render: (u) => (
        <span>
          {fmtNum(u.scans_used)}
          {u.plan === "trial" && <span className="text-fg-subtle"> / {fmtNum(u.trial_scan_limit)}</span>}
        </span>
      ),
    },
    { key: "created_at", header: "Signed up", sort: "created_at", render: (u) => <span className="whitespace-nowrap">{fmtDate(u.created_at)}</span> },
    { key: "last_active_at", header: "Last active", sort: "last_active_at", render: (u) => <span className="whitespace-nowrap text-fg-muted">{fmtRelative(u.last_active_at)}</span> },
    { key: "mrr_usd", header: "MRR", sort: "mrr_usd", align: "right", render: (u) => (Number(u.mrr_usd) ? fmtUsd(Number(u.mrr_usd)) : <span className="text-fg-subtle">—</span>) },
    { key: "ltv_usd", header: "Net revenue", sort: "ltv_usd", align: "right", render: (u) => (Number(u.ltv_usd) ? fmtUsd(Number(u.ltv_usd)) : <span className="text-fg-subtle">—</span>) },
    { key: "attribution_source", header: "Source", sort: "attribution_source", render: (u) => <span className="text-fg-muted">{u.attribution_source ?? "—"}</span> },
  ];

  return (
    <>
      <OpsPageHeader
        title="Users"
        description={
          <>
            Everyone with a Point & Eat account. Facts refresh about every 10 minutes
            {res.data?.factsRefreshedAt ? ` (last ${fmtRelative(res.data.factsRefreshedAt)})` : ""}; open a user for live numbers.
          </>
        }
        actions={<CsvButton href={`/api/ops/users?${exportQs.toString()}`} />}
      />

      <div className="mb-4 flex flex-wrap items-end gap-2">
        <Input aria-label="Search by email or name" placeholder="Search email or name…" value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 max-w-xs rounded-xl text-sm" />
        <Select aria-label="Plan" value={filters.plan ?? ""} onChange={(e) => set({ plan: e.target.value })} className="h-9 w-auto rounded-xl py-0 text-sm">
          <option value="">All plans</option>
          <option value="trial">Trial</option>
          <option value="monthly">Monthly</option>
          <option value="annual">Annual</option>
          <option value="comp">Complimentary</option>
        </Select>
        <Select aria-label="Subscription status" value={filters.subscription_status ?? ""} onChange={(e) => set({ subscription_status: e.target.value })} className="h-9 w-auto rounded-xl py-0 text-sm">
          <option value="">Any subscription</option>
          <option value="none">No subscription</option>
          {SUBSCRIPTION_STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
        <Select aria-label="Segment" value={filters.segment ?? ""} onChange={(e) => set({ segment: e.target.value })} className="h-9 w-auto max-w-56 rounded-xl py-0 text-sm">
          <option value="">Any segment</option>
          {(segments.data?.segments ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.member_count !== null ? ` (${fmtNum(s.member_count)})` : ""}
            </option>
          ))}
        </Select>
        <label className="flex items-center gap-1 text-xs text-fg-muted">
          Signed up
          <Input aria-label="Signed up from" type="date" value={filters.from ?? ""} max={filters.to} onChange={(e) => set({ from: e.target.value })} className="h-9 w-auto rounded-xl text-sm" />
        </label>
        <label className="flex items-center gap-1 text-xs text-fg-muted">
          to
          <Input aria-label="Signed up to" type="date" value={filters.to ?? ""} min={filters.from} onChange={(e) => set({ to: e.target.value })} className="h-9 w-auto rounded-xl text-sm" />
        </label>
        <Input aria-label="Acquisition source" placeholder="Source (e.g. google, direct, unknown)" defaultValue={filters.source ?? ""} key={filters.source ?? ""} onBlur={(e) => e.target.value.trim() !== (filters.source ?? "") && set({ source: e.target.value.trim() })} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} className="h-9 w-56 rounded-xl text-sm" />
        {active > 0 && (
          <Button size="sm" variant="ghost" onClick={() => set({ plan: "", subscription_status: "", segment: "", from: "", to: "", source: "" })}>
            <X className="h-4 w-4" aria-hidden /> Clear filters
          </Button>
        )}
      </div>

      {res.error && <ErrorNote error={res.error} onRetry={() => res.refetch()} />}
      <Panel
        bodyClassName="p-0"
        title={res.data ? `${fmtNum(res.data.total)} ${res.data.total === 1 ? "user" : "users"}${res.data.segment?.name ? ` in “${res.data.segment.name}”` : ""}` : "Users"}
      >
        {res.isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : res.data && !res.data.total && !debounced && !active ? (
          <div className="p-4">
            <EmptyNote title="No users yet" body="Users appear here after they sign up and the user facts view refreshes (about every 10 minutes, from the automations cron)." />
          </div>
        ) : (
          <ServerTable
            rows={res.data?.users ?? []}
            columns={columns}
            rowKey={(u) => u.user_id}
            sort={filters.sort ?? "created_at"}
            dir={(filters.dir as "asc" | "desc") ?? "desc"}
            onSort={(sort, dir) => set({ sort, dir })}
            onRowClick={(u) => router.push(`/users/${u.user_id}`)}
            empty="No users match these filters."
          />
        )}
      </Panel>
      {res.data && <Pager page={page} total={res.data.total} limit={LIMIT} onPage={(p) => set({ page: String(p) }, false)} />}
    </>
  );
}
