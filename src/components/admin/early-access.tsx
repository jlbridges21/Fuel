"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, UserCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, EmptyState, Input, Select, Skeleton, Tag } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { GOALS, labelFor, PLATFORMS, TRACKING_NOW } from "@/lib/early-access";

interface Req {
  id: string;
  created_at: string;
  first_name: string;
  email: string;
  age_range: string | null;
  goal: string | null;
  platform: string | null;
  tracking_now: string | null;
  heard_from: string | null;
  wish: string | null;
  marketing_opt_in: boolean;
  source: string | null;
  status: "new" | "contacted" | "invited" | "joined" | "removed";
  admin_note: string | null;
  has_account: boolean;
}

const STATUS: Array<{ value: Req["status"]; label: string }> = [
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "invited", label: "Invited" },
  { value: "joined", label: "Joined" },
  { value: "removed", label: "Removed" },
];

const csvCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

/** Administration → Early access: the waitlist from pointandeat.com/download. */
export function EarlyAccessPanel() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-early-access"], queryFn: () => api<{ requests: Req[] }>("/api/admin/early-access") });
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"all" | Req["status"]>("all");
  const all = q.data?.requests ?? [];
  const shown = all.filter((r) => (status === "all" || r.status === status) && (!search || `${r.first_name} ${r.email}`.toLowerCase().includes(search.toLowerCase())));
  const [now] = useState(() => Date.now());
  const week = all.filter((r) => now - new Date(r.created_at).getTime() < 7 * 86_400_000).length;

  const update = async (id: string, patch: Partial<Pick<Req, "status" | "admin_note">>) => {
    try {
      await api("/api/admin/early-access", { method: "PATCH", json: { id, ...patch } });
      qc.invalidateQueries({ queryKey: ["admin-early-access"] });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const exportCsv = () => {
    const cols = ["created_at", "first_name", "email", "age_range", "goal", "platform", "tracking_now", "heard_from", "wish", "marketing_opt_in", "status", "has_account", "source"] as const;
    const rows = [cols.join(","), ...shown.map((r) => cols.map((c) => csvCell(r[c])).join(","))];
    const url = URL.createObjectURL(new Blob([rows.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `point-and-eat-early-access-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (q.isLoading) return <Skeleton className="h-64" />;
  if (q.isError) return <Card className="p-4 text-sm text-danger">{errorMessage(q.error)} If this mentions a missing table, run the latest Supabase migration.</Card>;

  const count = (k: string, v: string) => all.filter((r) => (r as unknown as Record<string, unknown>)[k] === v).length;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Requests" value={all.length} sub={`${week} this week`} />
        <Stat label="iPhone" value={count("platform", "iphone") + count("platform", "both")} sub={`${count("platform", "android")} Android only`} />
        <Stat label="Already have an account" value={all.filter((r) => r.has_account).length} />
        <Stat label="OK to email" value={all.filter((r) => r.marketing_opt_in).length} />
      </div>
      <Card className="divide-y divide-line overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          <div className="flex-1 font-bold">Early-access requests</div>
          <Input className="h-9 w-full text-sm sm:w-52" placeholder="Search name or email" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search requests" />
          <Select className="h-9 w-full text-sm sm:w-36" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Filter by status">
            <option value="all">All statuses</option>
            {STATUS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
          <Button size="sm" variant="secondary" onClick={exportCsv} disabled={!shown.length}>
            <Download className="h-4 w-4" /> CSV
          </Button>
        </div>
        {shown.length === 0 && <EmptyState icon={<UserCheck className="h-7 w-7" />} title="No requests yet" body="Requests from pointandeat.com/download appear here, and admins get a push notification for each new one." />}
        {shown.map((r) => (
          <div key={r.id} className="space-y-1.5 px-4 py-3" data-testid="early-access-row">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-medium">
                  {r.first_name} {r.has_account && <Tag tone="success">has account</Tag>} {r.marketing_opt_in && <Tag>OK to email</Tag>}
                </div>
                <div className="text-xs text-fg-muted">
                  <a className="underline" href={`mailto:${r.email}`}>
                    {r.email}
                  </a>{" "}
                  · {new Date(r.created_at).toLocaleString()}
                </div>
              </div>
              <Select className="h-9 w-32 text-sm" value={r.status} onChange={(e) => update(r.id, { status: e.target.value as Req["status"] })} aria-label={`Status for ${r.email}`}>
                {STATUS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {r.goal && <Tag tone="primary">{labelFor(GOALS, r.goal)}</Tag>}
              {r.age_range && <Tag>{r.age_range}</Tag>}
              {r.platform && <Tag>{labelFor(PLATFORMS, r.platform)}</Tag>}
              {r.tracking_now && <Tag>{labelFor(TRACKING_NOW, r.tracking_now)}</Tag>}
              {r.heard_from && <Tag>via {r.heard_from}</Tag>}
            </div>
            {r.wish && <p className="text-sm text-fg-muted">“{r.wish}”</p>}
          </div>
        ))}
      </Card>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: number; sub?: string }) {
  return (
    <Card className="p-3">
      <div className="text-xs text-fg-muted">{label}</div>
      <div className="font-display text-2xl font-extrabold tabular">{value}</div>
      {sub && <div className="text-[11px] text-fg-subtle">{sub}</div>}
    </Card>
  );
}
