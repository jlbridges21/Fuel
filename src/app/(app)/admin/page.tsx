"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ExternalLink, Mail, ShieldCheck, ShieldOff, Trash2, UserCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, Card, cn, EmptyState, Field, Input, PageHeader, Segmented, Select, Skeleton, Switch, Tag } from "@/components/ui/primitives";
import { ProgressBar } from "@/components/ui/rings";
import { EarlyAccessPanel } from "@/components/admin/early-access";
import { RemindersPanel } from "@/components/admin/reminders";
import { Sheet } from "@/components/ui/sheet";
import { FEATURE_LABEL, type AppSettings, type UsageFeature } from "@/lib/ai/settings";
import { api, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { adminOrigin } from "@/lib/site/hosts";

/** The desktop admin platform (admin.pointandeat.com; admin.localhost in development). */
function adminUrl() {
  return adminOrigin(window.location.host, process.env.NEXT_PUBLIC_ADMIN_URL);
}

type Range = "today" | "7" | "30" | "month" | "prev_month" | "all";
const usd = (n: number | null | undefined, digits = 2) => (n === null || n === undefined ? "—" : n < 0.01 && n > 0 ? `$${n.toFixed(4)}` : `$${n.toFixed(digits)}`);
const ms = (n: number | null) => (n === null ? "—" : n < 1000 ? `${Math.round(n)} ms` : `${(n / 1000).toFixed(1)} s`);

type Tab = "overview" | "usage" | "users" | "early-access" | "reminders" | "settings" | "health";
const TABS: Array<{ value: Tab; label: string }> = [
  { value: "overview", label: "Overview" },
  { value: "users", label: "Users" },
  { value: "early-access", label: "Early access" },
  { value: "reminders", label: "Reminders" },
  { value: "usage", label: "AI requests" },
  { value: "settings", label: "AI settings" },
  { value: "health", label: "Errors & storage" },
];

type Plan = "trial" | "monthly" | "annual" | "comp";
const PLAN_OPTIONS: Plan[] = ["trial", "monthly", "annual", "comp"];
const PLAN_NAME: Record<Plan, string> = { trial: "Free trial", monthly: "Monthly", annual: "Annual", comp: "Complimentary" };

export default function AdminPage() {
  const me = useMe();
  const [tab, setTab] = useState<Tab>("overview");
  // Deep links such as /admin?tab=early-access (used by admin push notifications).
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab") as Tab | null;
    if (t && TABS.some((x) => x.value === t)) setTab(t);
  }, []);
  if (me.data && me.data.profile.role !== "super_admin") return <EmptyState title="Administrator access required" />;
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Administration"
        back="/profile"
        action={
          <a
            href="https://admin.pointandeat.com"
            onClick={(e) => {
              e.preventDefault();
              window.location.href = adminUrl();
            }}
            className="inline-flex h-9 items-center gap-1 rounded-xl px-3 text-sm font-semibold text-primary hover:bg-muted">
            Open full admin
            <ExternalLink className="h-4 w-4" aria-hidden />
          </a>
        }
      />
      <div className="space-y-4 px-4 pb-8">
        <div className="no-scrollbar -mx-4 overflow-x-auto px-4">
          <Segmented
            className="min-w-[820px]"
            size="sm"
            value={tab}
            onChange={setTab}
            options={TABS}
          />
        </div>
        {tab === "overview" && <Overview />}
        {tab === "usage" && <UsageHistory />}
        {tab === "users" && <Users />}
        {tab === "early-access" && <EarlyAccessPanel />}
        {tab === "reminders" && <RemindersPanel />}
        {tab === "settings" && <SettingsPanel />}
        {tab === "health" && <Health />}
      </div>
    </div>
  );
}

const RANGE_OPTS: Array<{ value: Range; label: string }> = [
  { value: "today", label: "Today" },
  { value: "7", label: "7d" },
  { value: "30", label: "30d" },
  { value: "month", label: "Month" },
  { value: "prev_month", label: "Last mo." },
  { value: "all", label: "All" },
];

interface Agg {
  key: string;
  requests: number;
  success: number;
  cost: number;
  avgCost: number;
  share: number;
  avgDurationMs: number | null;
  inputTokens: number;
  outputTokens: number;
}

function Overview() {
  const [range, setRange] = useState<Range>("month");
  const q = useQuery({
    queryKey: ["admin-overview", range],
    queryFn: () =>
      api<{
        budget: { perUserMonthlyUsd: number; totalAlertUsd: number; spentMonth: number; spentToday: number; projected: number | null; projectionReliable: boolean; usersNearLimit: number; usersBlocked: number };
        totals: { users: number; activeUsers: number; meals: number; scans: number; aiRequests: number; blocked: number; rangeCost: number; successRate: number | null; avgDurationMs: number | null; avgScanCost: number | null };
        byFeature: Agg[];
        byModel: Array<Agg & { provider: string; model: string }>;
        byUser: Array<Agg & { name: string; scans: number; coach: number; topFeature: string | null }>;
      }>(`/api/admin/overview?range=${range}`),
  });
  const d = q.data;
  return (
    <div className="space-y-4">
      {d && (
        <Card className="space-y-2 p-5">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-fg-muted">AI spend this month</span>
            <Tag tone="primary">{usd(d.budget.perUserMonthlyUsd)} per person</Tag>
          </div>
          <div className="font-display text-3xl font-extrabold tabular">
            {usd(d.budget.spentMonth)} <span className="text-lg font-medium text-fg-muted">across everyone</span>
          </div>
          <ProgressBar value={Math.min(1, d.budget.spentMonth / d.budget.totalAlertUsd)} color={d.budget.spentMonth >= d.budget.totalAlertUsd ? "var(--warning)" : "var(--primary)"} height={10} />
          <div className="flex flex-wrap justify-between gap-2 text-sm text-fg-muted">
            <span>Alert level {usd(d.budget.totalAlertUsd)} (warns only, never blocks)</span>
            <span>Today {usd(d.budget.spentToday, 4)}</span>
          </div>
          <div className="text-sm">
            Projected month-end:{" "}
            {d.budget.projected === null ? (
              <span className="text-fg-muted">not enough data yet</span>
            ) : (
              <b className="tabular">
                {usd(d.budget.projected)}
                {!d.budget.projectionReliable && <span className="font-normal text-fg-muted"> (early estimate)</span>}
              </b>
            )}
          </div>
          {d.budget.spentMonth >= d.budget.totalAlertUsd && (
            <p className="flex items-center gap-1.5 text-sm text-warning">
              <AlertTriangle className="h-4 w-4" /> Total spend has passed the alert level. AI keeps working for everyone.
            </p>
          )}
          <p className="text-sm text-fg-muted">
            {d.budget.usersBlocked} {d.budget.usersBlocked === 1 ? "person has" : "people have"} reached their own limit this month · {d.budget.usersNearLimit} at 80% or more
          </p>
          <p className="text-[11px] text-fg-subtle">Estimated from provider-reported token usage × the stored price table. Not an invoice — check your provider dashboard for billed amounts.</p>
        </Card>
      )}
      <Segmented size="sm" value={range} onChange={setRange} options={RANGE_OPTS} />
      {q.isLoading ? (
        <Skeleton className="h-64" />
      ) : d ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Metric label="Users" value={`${d.totals.users}`} sub={`${d.totals.activeUsers} active (30d)`} />
            <Metric label="Meals logged" value={d.totals.meals.toLocaleString()} sub="all time" />
            <Metric label="Food scans" value={d.totals.scans.toLocaleString()} sub={`avg ${usd(d.totals.avgScanCost, 4)} / scan`} />
            <Metric label="AI requests" value={d.totals.aiRequests.toLocaleString()} sub={`${usd(d.totals.rangeCost, 4)} in range`} />
            <Metric label="Success rate" value={d.totals.successRate === null ? "—" : `${Math.round(d.totals.successRate * 100)}%`} />
            <Metric label="Avg duration" value={ms(d.totals.avgDurationMs)} />
            <Metric label="Blocked by budget" value={`${d.totals.blocked}`} />
          </div>
          <AggTable title="Cost by feature" rows={d.byFeature.map((r) => ({ ...r, label: FEATURE_LABEL[r.key as UsageFeature] ?? r.key }))} />
          <AggTable title="Cost by model" rows={d.byModel.map((r) => ({ ...r, label: `${r.model}`, sub: r.provider }))} showTokens />
          <AggTable title="Cost by user" rows={d.byUser.map((r) => ({ ...r, label: r.name, sub: `${r.scans} scans · ${r.coach} coach · top: ${r.topFeature ? FEATURE_LABEL[r.topFeature as UsageFeature] ?? r.topFeature : "—"}` }))} />
        </>
      ) : null}
    </div>
  );
}

function Metric({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card className="p-3.5">
      <div className="text-xs text-fg-muted">{label}</div>
      <div className="text-xl font-extrabold tabular">{value}</div>
      {sub && <div className="text-[11px] text-fg-subtle">{sub}</div>}
    </Card>
  );
}

function AggTable({ title, rows, showTokens }: { title: string; rows: Array<Agg & { label: string; sub?: string }>; showTokens?: boolean }) {
  return (
    <Card className="overflow-hidden">
      <div className="px-4 pt-4 font-bold">{title}</div>
      {rows.length === 0 ? (
        <p className="p-4 text-sm text-fg-muted">No AI requests in this range.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-xs text-fg-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Name</th>
                <th className="px-2 py-2 text-right font-medium">Requests</th>
                <th className="px-2 py-2 text-right font-medium">Cost</th>
                <th className="px-2 py-2 text-right font-medium">Avg / req</th>
                <th className="px-2 py-2 text-right font-medium">Share</th>
                <th className="px-2 py-2 text-right font-medium">{showTokens ? "Tokens in/out" : "Avg time"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.key}>
                  <td className="px-4 py-2.5">
                    <div className="font-medium">{r.label}</div>
                    {r.sub && <div className="text-[11px] text-fg-subtle">{r.sub}</div>}
                  </td>
                  <td className="px-2 text-right tabular">{r.requests}</td>
                  <td className="px-2 text-right font-semibold tabular">{usd(r.cost, 4)}</td>
                  <td className="px-2 text-right tabular">{usd(r.avgCost, 5)}</td>
                  <td className="px-2 text-right tabular">{Math.round(r.share * 100)}%</td>
                  <td className="px-2 text-right tabular">{showTokens ? `${r.inputTokens.toLocaleString()} / ${r.outputTokens.toLocaleString()}` : ms(r.avgDurationMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function UsageHistory() {
  const [range, setRange] = useState<Range>("30");
  const [feature, setFeature] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const q = useQuery({
    queryKey: ["admin-usage", range, feature, status, page],
    queryFn: () =>
      api<{ rows: Array<{ id: string; created_at: string; user: string; feature: string; model: string; status: string; duration_ms: number | null; input_tokens: number | null; output_tokens: number | null; cached_input_tokens: number | null; audio_seconds: number | null; image_count: number | null; estimated_cost_usd: number; error_category: string | null }>; total: number }>(
        `/api/admin/usage?range=${range}&page=${page}${feature ? `&feature=${feature}` : ""}${status ? `&status=${status}` : ""}`,
      ),
  });
  return (
    <div className="space-y-3">
      <Segmented size="sm" value={range} onChange={(v) => (setRange(v), setPage(0))} options={RANGE_OPTS} />
      <div className="grid grid-cols-2 gap-2">
        <Select value={feature} onChange={(e) => (setFeature(e.target.value), setPage(0))} aria-label="Feature filter">
          <option value="">All features</option>
          {Object.entries(FEATURE_LABEL).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </Select>
        <Select value={status} onChange={(e) => (setStatus(e.target.value), setPage(0))} aria-label="Status filter">
          <option value="">All statuses</option>
          <option value="success">Success</option>
          <option value="error">Failed</option>
          <option value="blocked">Blocked</option>
          <option value="pending">Pending</option>
        </Select>
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="text-left text-xs text-fg-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Time</th>
              <th className="px-2 font-medium">User</th>
              <th className="px-2 font-medium">Feature</th>
              <th className="px-2 font-medium">Model</th>
              <th className="px-2 text-right font-medium">Usage</th>
              <th className="px-2 text-right font-medium">Duration</th>
              <th className="px-2 text-right font-medium">Cost</th>
              <th className="px-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {q.data?.rows.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap px-3 py-2 text-xs">{new Date(r.created_at).toLocaleString()}</td>
                <td className="px-2">{r.user}</td>
                <td className="px-2">{FEATURE_LABEL[r.feature as UsageFeature] ?? r.feature}</td>
                <td className="px-2 text-xs">{r.model}</td>
                <td className="px-2 text-right text-xs tabular">
                  {r.audio_seconds ? `${Math.round(r.audio_seconds)}s audio` : `${(r.input_tokens ?? 0) + (r.cached_input_tokens ?? 0)} / ${r.output_tokens ?? 0}`}
                  {r.image_count ? ` · ${r.image_count} img` : ""}
                </td>
                <td className="px-2 text-right tabular">{ms(r.duration_ms)}</td>
                <td className="px-2 text-right tabular">{usd(Number(r.estimated_cost_usd), 5)}</td>
                <td className="px-3">
                  <Tag tone={r.status === "success" ? "success" : r.status === "error" || r.status === "blocked" ? "warning" : "neutral"}>
                    {r.status}
                    {r.error_category ? ` · ${r.error_category}` : ""}
                  </Tag>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {q.data?.rows.length === 0 && <p className="p-4 text-sm text-fg-muted">No requests.</p>}
      </Card>
      <div className="flex items-center justify-between text-sm">
        <Button size="sm" variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
          Previous
        </Button>
        <span className="text-fg-muted">
          {q.data ? `${page * 50 + 1}–${Math.min((page + 1) * 50, q.data.total)} of ${q.data.total}` : ""}
        </span>
        <Button size="sm" variant="secondary" disabled={!q.data || (page + 1) * 50 >= q.data.total} onClick={() => setPage((p) => p + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}

function Users() {
  const qc = useQueryClient();
  const me = useMe();
  const q = useQuery({
    queryKey: ["admin-users"],
    queryFn: () =>
      api<{
        users: Array<{ id: string; email: string; display_name: string | null; role: string; status: string; created_at: string; last_sign_in_at: string | null; email_confirmed: boolean; plan: Plan; trial_scan_limit: number; scans_used: number }>;
        invitations: Array<{ email: string; status: string; grant_role: string; registered: boolean; created_at: string }>;
      }>("/api/admin/users"),
  });
  const [email, setEmail] = useState("");
  const [sendInvite, setSendInvite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [delUser, setDelUser] = useState<{ id: string; email: string } | null>(null);
  const [confirm, setConfirm] = useState("");
  const [roleUser, setRoleUser] = useState<{ id: string; email: string; makeAdmin: boolean } | null>(null);
  const [search, setSearch] = useState("");
  const [planFilter, setPlanFilter] = useState<"all" | Plan>("all");
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-users"] });
  const allUsers = q.data?.users ?? [];
  const shown = allUsers.filter((u) => (planFilter === "all" || u.plan === planFilter) && (!search || `${u.email} ${u.display_name ?? ""}`.toLowerCase().includes(search.toLowerCase())));
  const setPlan = async (u: { id: string; email: string }, plan: Plan) => {
    try {
      await api("/api/admin/users", { method: "PATCH", json: { user_id: u.id, action: "set_plan", plan } });
      toast.success(`${u.email} is now on ${PLAN_NAME[plan]}`);
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const invite = async () => {
    setBusy(true);
    try {
      const res = await api<{ invited: boolean; warning?: string }>("/api/admin/users", { method: "POST", json: { email, sendInvite } });
      if (res.warning) toast.warning(res.warning);
      else toast.success(res.invited ? "Invitation sent" : "Email approved — they can now sign up");
      setEmail("");
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };

  const act = async (user_id: string, action: string) => {
    try {
      await api("/api/admin/users", { method: "PATCH", json: { user_id, action } });
      refresh();
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    }
  };

  return (
    <div className="space-y-4">
      <Card className="space-y-3 p-4">
        <div className="font-bold">Invite someone</div>
        <p className="text-xs text-fg-muted">Anyone can sign up for the free trial. Use this to send an invitation email, or to pre-approve an email before they sign up.</p>
        <Input type="email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <label className="flex items-center justify-between text-sm">
          <span>Also send an invitation email</span>
          <Switch checked={sendInvite} onChange={setSendInvite} label="Send invitation email" />
        </label>
        <Button onClick={invite} loading={busy} disabled={!/\S+@\S+\.\S+/.test(email)}>
          <UserCheck className="h-4 w-4" /> Approve email
        </Button>

      </Card>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Metric label="Accounts" value={`${allUsers.length}`} />
        <Metric label="On free trial" value={`${allUsers.filter((u) => u.plan === "trial").length}`} sub={`${allUsers.filter((u) => u.plan === "trial" && u.scans_used >= u.trial_scan_limit).length} out of scans`} />
        <Metric label="Paying" value={`${allUsers.filter((u) => u.plan === "monthly" || u.plan === "annual").length}`} sub={`${allUsers.filter((u) => u.plan === "annual").length} annual · ${allUsers.filter((u) => u.plan === "monthly").length} monthly`} />
        <Metric label="Complimentary" value={`${allUsers.filter((u) => u.plan === "comp").length}`} />
      </div>

      <Card className="divide-y divide-line overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          <div className="flex-1 font-bold">Users</div>
          <Input className="h-9 w-full text-sm sm:w-56" placeholder="Search name or email" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search users" />
          <Select className="h-9 w-full text-sm sm:w-40" value={planFilter} onChange={(e) => setPlanFilter(e.target.value as "all" | Plan)} aria-label="Filter by plan">
            <option value="all">All plans</option>
            {PLAN_OPTIONS.map((p) => (
              <option key={p} value={p}>
                {PLAN_NAME[p]}
              </option>
            ))}
          </Select>
        </div>
        {shown.map((u) => (
          <div key={u.id} className="flex flex-wrap items-center gap-2 px-4 py-3" data-testid="admin-user-row">
            <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
              <div className="font-medium">
                {u.display_name ?? u.email} {u.role === "super_admin" && <Tag tone="primary">admin</Tag>} {u.status === "disabled" && <Tag tone="warning">disabled</Tag>}
              </div>
              <div className="text-xs text-fg-muted">
                {u.email} · joined {new Date(u.created_at).toLocaleDateString()} · {u.email_confirmed ? "confirmed" : "unconfirmed"} · last sign-in {u.last_sign_in_at ? new Date(u.last_sign_in_at).toLocaleDateString() : "never"}
              </div>
              <div className="mt-0.5 text-xs text-fg-muted">
                {u.scans_used} scan{u.scans_used === 1 ? "" : "s"} used{u.plan === "trial" ? ` of ${u.trial_scan_limit}` : ""}
                {u.plan === "trial" && u.scans_used >= u.trial_scan_limit && <Tag tone="warning" className="ml-1.5">out of scans</Tag>}
              </div>
            </div>
            <Select className="h-9 w-40 text-sm" value={u.plan} onChange={(e) => setPlan(u, e.target.value as Plan)} aria-label={`Plan for ${u.email}`}>
              {PLAN_OPTIONS.map((p) => (
                <option key={p} value={p}>
                  {PLAN_NAME[p]}
                </option>
              ))}
            </Select>
            {u.id !== me.data?.profile.id && (
              <div className="flex gap-1">
                <Button size="sm" variant="secondary" onClick={() => setRoleUser({ id: u.id, email: u.email, makeAdmin: u.role !== "super_admin" })}>
                  <ShieldCheck className="h-4 w-4" />
                  {u.role === "super_admin" ? "Remove admin" : "Make admin"}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => act(u.id, u.status === "disabled" ? "enable" : "disable")}>
                  {u.status === "disabled" ? <CheckCircle2 className="h-4 w-4" /> : <ShieldOff className="h-4 w-4" />}
                  {u.status === "disabled" ? "Enable" : "Disable"}
                </Button>
                <Button size="sm" variant="ghost" className="text-danger" onClick={() => setDelUser({ id: u.id, email: u.email })} aria-label={`Remove ${u.email}`}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>
        ))}
      </Card>

      <Card className="divide-y divide-line overflow-hidden">
        <div className="px-4 py-3 font-bold">Approved emails</div>
        {q.data?.invitations.map((i) => (
          <div key={i.email} className="flex items-center gap-2 px-4 py-3 text-sm">
            <Mail className="h-4 w-4 text-fg-subtle" />
            <span className="flex-1 truncate">{i.email}</span>
            <Tag tone={i.registered ? "success" : i.status === "revoked" ? "warning" : "neutral"}>{i.registered ? "registered" : i.status}</Tag>
            {!i.registered && i.status === "approved" && (
              <button
                className="text-xs font-semibold text-danger"
                onClick={async () => {
                  await api("/api/admin/users", { method: "DELETE", json: { email: i.email } }).catch((e) => toast.error(errorMessage(e)));
                  refresh();
                }}
              >
                Revoke
              </button>
            )}
          </div>
        ))}
      </Card>

      <Sheet
        open={Boolean(roleUser)}
        onOpenChange={(o) => !o && setRoleUser(null)}
        title={roleUser?.makeAdmin ? "Make admin?" : "Remove admin?"}
        description={
          roleUser?.makeAdmin
            ? `${roleUser?.email} will be able to see every user, invite and remove people, and change AI settings.`
            : `${roleUser?.email} will become a regular user.`
        }
      >
        <Button
          className="w-full"
          variant={roleUser?.makeAdmin ? "primary" : "danger"}
          onClick={async () => {
            if (await act(roleUser!.id, roleUser!.makeAdmin ? "make_admin" : "make_user")) {
              toast.success(roleUser!.makeAdmin ? "Admin added" : "Admin removed");
              setRoleUser(null);
            }
          }}
        >
          {roleUser?.makeAdmin ? "Make admin" : "Remove admin"}
        </Button>
      </Sheet>

      <Sheet open={Boolean(delUser)} onOpenChange={(o) => !o && (setDelUser(null), setConfirm(""))} title="Remove user?" description={`Permanently deletes ${delUser?.email} and all of their data.`}>
        <div className="space-y-3">
          <Input placeholder='Type "DELETE" to confirm' value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          <Button
            variant="danger"
            className="w-full"
            disabled={confirm !== "DELETE"}
            onClick={async () => {
              try {
                await api("/api/admin/users", { method: "DELETE", json: { user_id: delUser!.id, confirm: "DELETE" } });
                toast.success("User removed");
                setDelUser(null);
                setConfirm("");
                refresh();
              } catch (e) {
                toast.error(errorMessage(e));
              }
            }}
          >
            Remove permanently
          </Button>
        </div>
      </Sheet>
    </div>
  );
}

interface SettingsResponse {
  settings: AppSettings;
  supportedModels: Array<{ provider: "anthropic" | "openai"; model: string; label: string; vision: boolean; text: boolean; transcription: boolean }>;
  providers: Record<"anthropic" | "openai", { configured: boolean; key: string | null }>;
  usda: { configured: boolean; key: string | null };
  push: { configured: boolean };
  cron: { configured: boolean };
}

function SettingsPanel() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-settings"], queryFn: () => api<SettingsResponse>("/api/admin/settings") });
  const pricing = useQuery({ queryKey: ["admin-pricing"], queryFn: () => api<{ pricing: Array<{ id: number; provider: string; model: string; input_per_mtok: number; output_per_mtok: number; cached_input_per_mtok: number; audio_per_minute: number; effective_from: string; source_note: string | null }> }>("/api/admin/pricing") });
  const [s, setS] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (q.data && !s) setS(q.data.settings);
  }, [q.data, s]);
  if (!q.data || !s) return <Skeleton className="h-96" />;
  const d = q.data;
  const features = Object.keys(s.models) as Array<keyof AppSettings["models"]>;

  const save = async () => {
    setSaving(true);
    try {
      const res = await api<{ settings: AppSettings }>("/api/admin/settings", { method: "PUT", json: s });
      setS(res.settings);
      qc.invalidateQueries({ queryKey: ["me"] });
      toast.success("Settings saved");
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setSaving(false);
  };

  return (
    <div className="space-y-4">
      <Card className="grid grid-cols-2 gap-3 p-4 text-sm md:grid-cols-5">
        {(
          [
            ["Anthropic", d.providers.anthropic.configured, d.providers.anthropic.key],
            ["OpenAI", d.providers.openai.configured, d.providers.openai.key],
            ["USDA key", d.usda.configured, d.usda.key ?? "DEMO_KEY"],
            ["Web Push", d.push.configured, null],
            ["Cron secret", d.cron.configured, null],
          ] as const
        ).map(([l, ok, key]) => (
          <div key={l}>
            <div className="text-xs text-fg-muted">{l}</div>
            <div className={cn("font-semibold", ok ? "text-success" : "text-warning")}>{ok ? "Configured" : "Not set"}</div>
            {key && <div className="text-[11px] text-fg-subtle">{key}</div>}
          </div>
        ))}
      </Card>

      <Card className="space-y-3 p-4">
        <div className="font-bold">Budget & safeguards</div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <Field label="Per person / month ($)" htmlFor="b-u" hint="Hard limit, resets on the 1st (UTC)">
            <Input id="b-u" inputMode="decimal" value={s.budget.perUserMonthlyUsd} onChange={(e) => setS({ ...s, budget: { ...s.budget, perUserMonthlyUsd: Number(e.target.value) || 0 } })} />
          </Field>
          <Field label="Total alert level ($)" htmlFor="b-t" hint="Warns admins, never blocks">
            <Input id="b-t" inputMode="decimal" value={s.budget.totalAlertUsd} onChange={(e) => setS({ ...s, budget: { ...s.budget, totalAlertUsd: Number(e.target.value) || 1 } })} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <Field label="Per-user / minute" htmlFor="l-m">
            <Input id="l-m" inputMode="numeric" value={s.limits.perMinute} onChange={(e) => setS({ ...s, limits: { ...s.limits, perMinute: Number(e.target.value) || 1 } })} />
          </Field>
          <Field label="Per-user / hour" htmlFor="l-h">
            <Input id="l-h" inputMode="numeric" value={s.limits.perHour} onChange={(e) => setS({ ...s, limits: { ...s.limits, perHour: Number(e.target.value) || 1 } })} />
          </Field>
          <Field label="Max photos / meal" htmlFor="l-p">
            <Input id="l-p" inputMode="numeric" value={s.limits.maxPhotos} onChange={(e) => setS({ ...s, limits: { ...s.limits, maxPhotos: Math.min(4, Number(e.target.value) || 1) } })} />
          </Field>
          <Field label="Workout screenshots / upload" htmlFor="l-ss">
            <Input id="l-ss" inputMode="numeric" value={s.limits.maxScreenshots} onChange={(e) => setS({ ...s, limits: { ...s.limits, maxScreenshots: Math.min(4, Math.max(1, Number(e.target.value) || 1)) } })} />
          </Field>
          <Field label="Workout screenshot uploads / user / day" htmlFor="l-rd">
            <Input id="l-rd" inputMode="numeric" value={s.limits.runAiPerDay} onChange={(e) => setS({ ...s, limits: { ...s.limits, runAiPerDay: Math.min(200, Math.max(1, Number(e.target.value) || 1)) } })} />
          </Field>
          <Field label="Max recording (s)" htmlFor="l-r">
            <Input id="l-r" inputMode="numeric" value={s.limits.maxRecordingSeconds} onChange={(e) => setS({ ...s, limits: { ...s.limits, maxRecordingSeconds: Number(e.target.value) || 10 } })} />
          </Field>
        </div>
      </Card>

      <Card className="space-y-3 p-4">
        <div className="font-bold">iPhone app versions</div>
        <p className="text-xs text-fg-muted">Leave both blank normally. People on a version older than the minimum see &quot;Please update&quot; and can&apos;t use the app, so only set it after the new version is live in the App Store.</p>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <Field label="Minimum version" htmlFor="v-min" hint="Blocks older versions">
            <Input id="v-min" placeholder="1.0.0" value={s.app.minVersion} onChange={(e) => setS({ ...s, app: { ...s.app, minVersion: e.target.value.trim() } })} />
          </Field>
          <Field label="Recommended version" htmlFor="v-rec" hint="Shows a small reminder">
            <Input id="v-rec" placeholder="1.0.0" value={s.app.recommendedVersion} onChange={(e) => setS({ ...s, app: { ...s.app, recommendedVersion: e.target.value.trim() } })} />
          </Field>
        </div>
      </Card>

      <Card className="space-y-3 p-4">
        <div className="font-bold">Models & features</div>
        {features.map((f) => {
          const options = d.supportedModels.filter((m) => (f === "transcription" ? m.transcription : f === "photo" || f === "label" || f === "run_screenshot" ? m.vision : m.text));
          const ref = s.models[f];
          return (
            <div key={f} className="grid grid-cols-[1fr_auto] items-end gap-2 border-b border-line pb-3 last:border-none md:grid-cols-[12rem_1fr_7rem_auto]">
              <div className="col-span-2 text-sm font-medium md:col-span-1">{FEATURE_LABEL[f]}</div>
              <Select
                value={`${ref.provider}|${ref.model}`}
                onChange={(e) => {
                  const [provider, model] = e.target.value.split("|") as ["anthropic" | "openai", string];
                  setS({ ...s, models: { ...s.models, [f]: { ...ref, provider, model } } });
                }}
                aria-label={`${FEATURE_LABEL[f]} model`}
              >
                {options.map((m) => (
                  <option key={m.model} value={`${m.provider}|${m.model}`} disabled={!d.providers[m.provider].configured}>
                    {m.label}
                    {!d.providers[m.provider].configured ? " (no key)" : ""}
                  </option>
                ))}
              </Select>
              {f !== "transcription" ? (
                <Input className="hidden md:block" inputMode="numeric" value={ref.maxOutputTokens} onChange={(e) => setS({ ...s, models: { ...s.models, [f]: { ...ref, maxOutputTokens: Number(e.target.value) || 100 } } })} aria-label="Max output tokens" title="Max output tokens" />
              ) : (
                <span className="hidden md:block" />
              )}
              <Switch checked={s.features[f]} onChange={(v) => setS({ ...s, features: { ...s.features, [f]: v } })} label={`Enable ${FEATURE_LABEL[f]}`} />
            </div>
          );
        })}
        <p className="text-xs text-fg-muted">Default: Claude Haiku 5.5 for everything (lowest cost) and GPT-4o mini Transcribe for voice. Larger models cost roughly 20–40× more per request.</p>
      </Card>
      <Button size="lg" className="w-full" onClick={save} loading={saving}>
        Save AI settings
      </Button>

      <Card className="overflow-x-auto p-4">
        <div className="mb-2 font-bold">Price table (USD per 1M tokens)</div>
        <table className="w-full min-w-[560px] text-sm">
          <thead className="text-left text-xs text-fg-muted">
            <tr>
              <th className="py-1 font-medium">Model</th>
              <th className="font-medium">Input</th>
              <th className="font-medium">Output</th>
              <th className="font-medium">Cached</th>
              <th className="font-medium">Audio/min</th>
              <th className="font-medium">Since</th>
            </tr>
          </thead>
          <tbody>
            {pricing.data?.pricing.map((p) => (
              <tr key={p.id} className="border-t border-line">
                <td className="py-1.5">
                  {p.model}
                  {p.source_note && <div className="text-[11px] text-fg-subtle">{p.source_note}</div>}
                </td>
                <td className="tabular">${Number(p.input_per_mtok)}</td>
                <td className="tabular">${Number(p.output_per_mtok)}</td>
                <td className="tabular">${Number(p.cached_input_per_mtok)}</td>
                <td className="tabular">{Number(p.audio_per_minute) ? `$${Number(p.audio_per_minute)}` : "—"}</td>
                <td>{p.effective_from}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <PriceForm onSaved={() => pricing.refetch()} />
      </Card>
    </div>
  );
}

function PriceForm({ onSaved }: { onSaved: () => void }) {
  const [f, setF] = useState({ provider: "anthropic", model: "", input: "", output: "", cached: "", audio: "", from: new Date().toISOString().slice(0, 10) });
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-sm font-semibold text-primary">Add a price update</summary>
      <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
        <Select value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })} aria-label="Provider">
          <option value="anthropic">Anthropic</option>
          <option value="openai">OpenAI</option>
        </Select>
        <Input placeholder="model id" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} />
        <Input placeholder="input $/M" inputMode="decimal" value={f.input} onChange={(e) => setF({ ...f, input: e.target.value })} />
        <Input placeholder="output $/M" inputMode="decimal" value={f.output} onChange={(e) => setF({ ...f, output: e.target.value })} />
        <Input placeholder="cached $/M" inputMode="decimal" value={f.cached} onChange={(e) => setF({ ...f, cached: e.target.value })} />
        <Input placeholder="audio $/min" inputMode="decimal" value={f.audio} onChange={(e) => setF({ ...f, audio: e.target.value })} />
        <Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
        <Button
          onClick={async () => {
            try {
              await api("/api/admin/pricing", {
                method: "POST",
                json: { provider: f.provider, model: f.model.trim(), input_per_mtok: Number(f.input) || 0, output_per_mtok: Number(f.output) || 0, cached_input_per_mtok: Number(f.cached) || 0, audio_per_minute: Number(f.audio) || 0, effective_from: f.from, source_note: "Added by admin" },
              });
              toast.success("Price saved. Past requests keep the price recorded at the time.");
              onSaved();
            } catch (e) {
              toast.error(errorMessage(e));
            }
          }}
          disabled={!f.model}
        >
          Save price
        </Button>
      </div>
    </details>
  );
}

function IntegrationsPanel() {
  const q = useQuery({
    queryKey: ["admin-integrations"],
    queryFn: () =>
      api<{
        integrations: Array<{ user: string; provider: string; method: string; status: string; last_success_at: string | null; last_error: string | null; expiringSoon: boolean; credential_expires_at: string | null }>;
        counts: { garmin: number; apple_health: number; strava: number; success7d: number; failed7d: number };
        recentErrors: Array<{ provider: string; error: string | null; created_at: string }>;
        note: string;
      }>("/api/admin/integrations"),
  });
  if (!q.data) return <Skeleton className="h-32" />;
  const d = q.data;
  return (
    <Card className="space-y-3 p-4">
      <div className="font-bold">Health integrations</div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Metric label="Garmin connected" value={`${d.counts.garmin}`} />
        <Metric label="Apple Health connected" value={`${d.counts.apple_health}`} />
        <Metric label="Strava connected" value={`${d.counts.strava ?? 0}`} />
        <Metric label="Syncs (7d)" value={`${d.counts.success7d}`} />
        <Metric label="Failed (7d)" value={`${d.counts.failed7d}`} />
      </div>
      <div className="divide-y divide-line rounded-2xl border border-line">
        {d.integrations.map((i, idx) => (
          <div key={idx} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
            <span className="flex-1">
              {i.user} · {i.provider === "garmin" ? "Garmin" : i.provider === "strava" ? "Strava" : "Apple Health"} ({i.method === "personal_api" ? "Personal API" : i.method === "oauth" ? "OAuth" : "Shortcut"})
              <span className="block text-xs text-fg-muted">last sync {i.last_success_at ? new Date(i.last_success_at).toLocaleString() : "never"}{i.last_error ? ` · ${i.last_error}` : ""}</span>
            </span>
            {i.expiringSoon && <Tag tone="warning">key expires {i.credential_expires_at ? new Date(i.credential_expires_at).toLocaleDateString() : ""}</Tag>}
            <Tag tone={i.status === "connected" ? "success" : i.status === "error" ? "warning" : "neutral"}>{i.status}</Tag>
          </div>
        ))}
        {d.integrations.length === 0 && <p className="p-3 text-sm text-fg-muted">No integrations yet.</p>}
      </div>
      <p className="text-xs text-fg-subtle">{d.note} Users&apos; activity, weight and score values are not shown here.</p>
    </Card>
  );
}

/** Owner checklist for Point & Eat's Strava API application. Shows setup state only — never athlete data. */
function StravaSetupPanel() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["admin-strava"],
    queryFn: () => api<{ configured: boolean; missing: string[]; callbackDomain: string; redirectUri: string; webhookUrl: string; retentionDays: number; supportEmail: string | null; privacyUrl: string; subscription: { id: string; callback_url: string } | null }>("/api/admin/strava"),
  });
  const [busy, setBusy] = useState(false);
  if (!q.data) return <Skeleton className="h-32" />;
  const d = q.data;
  const act = async (action: "create" | "delete") => {
    setBusy(true);
    try {
      await api("/api/admin/strava", { method: "POST", json: { action, id: d.subscription?.id } });
      toast.success(action === "create" ? "Webhook subscription created" : "Webhook subscription removed");
      qc.invalidateQueries({ queryKey: ["admin-strava"] });
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };
  const step = (done: boolean, text: React.ReactNode) => (
    <li className="flex gap-2 text-sm">
      {done ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />}
      <span>{text}</span>
    </li>
  );
  return (
    <Card className="space-y-3 p-4" data-testid="strava-setup">
      <div className="flex items-center gap-2 font-bold">
        Strava setup {d.configured && d.subscription ? <Tag tone="success">Ready</Tag> : <Tag tone="warning">Not ready</Tag>}
      </div>
      <ul className="space-y-2">
        {step(d.configured, d.configured ? "Strava API keys are set." : <>Create an API application at strava.com/settings/api (Strava requires an active subscription for this), with Authorization Callback Domain <b>{d.callbackDomain}</b>, then add {d.missing.join(", ")} in Vercel and redeploy.</>)}
        {step(Boolean(d.subscription), d.subscription ? <>Webhook active (id {d.subscription.id}). Optionally set STRAVA_WEBHOOK_SUBSCRIPTION_ID={d.subscription.id}.</> : <>Create the webhook so new workouts arrive automatically ({d.webhookUrl}).</>)}
        {step(true, <>Strava workouts are kept {d.retentionDays} days (STRAVA_RETENTION_DAYS) and excluded from AI.</>)}
        {step(Boolean(d.supportEmail), d.supportEmail ? <>Support contact shown to users: {d.supportEmail}.</> : <>Add NEXT_PUBLIC_SUPPORT_EMAIL in Vercel and redeploy. Strava requires a support contact, shown on the privacy policy.</>)}
        {step(true, <>Privacy policy: <a href={d.privacyUrl} className="font-semibold text-primary underline">{d.privacyUrl}</a></>)}
      </ul>
      {d.configured && (
        <div className="flex gap-2">
          {!d.subscription ? (
            <Button size="sm" onClick={() => act("create")} loading={busy}>
              Create webhook
            </Button>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => act("delete")} loading={busy}>
              Remove webhook
            </Button>
          )}
        </div>
      )}
      <p className="text-xs text-fg-subtle">New Strava apps allow 1 connected athlete. To connect a second person, raise the limit to 10 in your Strava API settings first.</p>
    </Card>
  );
}

function Health() {
  const [cat, setCat] = useState("");
  const errors = useQuery({ queryKey: ["admin-errors", cat], queryFn: () => api<{ errors: Array<{ id: number; category: string; message: string; request_id: string | null; created_at: string; detail: Record<string, unknown> | null }>; last7Days: Record<string, number> }>(`/api/admin/errors${cat ? `?category=${cat}` : ""}`) });
  const storage = useQuery({ queryKey: ["admin-storage"], queryFn: () => api<{ mealPhotos: { count: number; bytesKnown: number }; progressPhotos: { count: number; bytesKnown: number }; eligibleForDeletion: number; runs: Array<{ job: string; last_run_at: string | null; last_success_at: string | null; detail: Record<string, unknown> | null }>; note: string }>("/api/admin/storage") });
  const [running, setRunning] = useState(false);
  const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;
  return (
    <div className="space-y-4">
      <IntegrationsPanel />
      <StravaSetupPanel />
      <Card className="space-y-2 p-4">
        <div className="font-bold">Storage</div>
        {storage.data && (
          <>
            <div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
              <Metric label="Meal photos" value={`${storage.data.mealPhotos.count}`} sub={mb(storage.data.mealPhotos.bytesKnown)} />
              <Metric label="Progress photos" value={`${storage.data.progressPhotos.count}`} sub={mb(storage.data.progressPhotos.bytesKnown)} />
              <Metric label="Due for deletion" value={`${storage.data.eligibleForDeletion}`} sub="older than 90 days" />
              <Metric
                label="Last cleanup"
                value={(() => {
                  const r = storage.data.runs.find((x) => x.job === "cleanup");
                  return r?.last_success_at ? new Date(r.last_success_at).toLocaleDateString() : "never";
                })()}
              />
            </div>
            <p className="text-[11px] text-fg-subtle">{storage.data.note}</p>
            {storage.data.runs.map((r) => (
              <div key={r.job} className="text-xs text-fg-muted">
                {r.job}: last run {r.last_run_at ? new Date(r.last_run_at).toLocaleString() : "never"}
              </div>
            ))}
          </>
        )}
        <Button
          size="sm"
          variant="secondary"
          loading={running}
          onClick={async () => {
            setRunning(true);
            try {
              const res = await api<{ result: Record<string, number> }>("/api/admin/storage", { method: "POST" });
              toast.success(`Cleanup done: ${res.result.expiredPhotos} expired, ${res.result.orphans} orphaned files removed`);
              storage.refetch();
            } catch (e) {
              toast.error(errorMessage(e));
            }
            setRunning(false);
          }}
        >
          Run cleanup now
        </Button>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between gap-2 p-4">
          <div className="font-bold">Errors</div>
          <Select className="h-9 w-44 text-sm" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Error category">
            <option value="">All categories</option>
            <option value="ai">AI</option>
            <option value="nutrition_db">Nutrition database</option>
            <option value="upload">Uploads</option>
            <option value="notification">Notifications</option>
            <option value="cleanup">Cleanup</option>
            <option value="app">App</option>
          </Select>
        </div>
        {errors.data && Object.keys(errors.data.last7Days).length > 0 && (
          <div className="flex flex-wrap gap-2 px-4 pb-2">
            {Object.entries(errors.data.last7Days).map(([k, v]) => (
              <Tag key={k} tone="warning">
                {k}: {v} (7d)
              </Tag>
            ))}
          </div>
        )}
        <div className="divide-y divide-line">
          {errors.data?.errors.map((e) => (
            <div key={e.id} className="px-4 py-2.5 text-sm">
              <div className="flex items-center gap-2">
                <Tag>{e.category}</Tag>
                <span className="flex-1 truncate">{e.message}</span>
                <span className="whitespace-nowrap text-xs text-fg-subtle">{new Date(e.created_at).toLocaleString()}</span>
              </div>
              {e.detail && <div className="mt-0.5 truncate font-mono text-[11px] text-fg-subtle">{JSON.stringify(e.detail)}</div>}
            </div>
          ))}
          {errors.data?.errors.length === 0 && <p className="p-4 text-sm text-fg-muted">No errors recorded. 🎉</p>}
        </div>
      </Card>
    </div>
  );
}

