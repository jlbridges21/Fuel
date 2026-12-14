"use client";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Ban, Gift, MailMinus, MailPlus, Plus, RefreshCw, ShieldCheck, Trash2, UserCheck, Workflow } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useOps, useOpsQuery } from "@/components/ops/context";
import { Pager, PlanTag, SubStatusTag } from "@/components/ops/customers";
import { SupportThread, type SupportThreadData } from "@/components/ops/support-thread";
import { ConfirmDialog, DataTable, EmptyNote, ErrorNote, Panel, Stat, Tabs } from "@/components/ops/ui";
import { Button, Input, Select, Skeleton, Tag } from "@/components/ui/primitives";
import { api, ApiError, errorMessage } from "@/lib/client/api";
import { fmtDate, fmtNum, fmtRelative, fmtUsd } from "@/lib/ops/format";
import { ACTION_LABEL, type UserActionName } from "@/lib/ops/user-actions";

type Facts = Record<string, unknown> & {
  plan: string;
  scans_used: number;
  scans_remaining: number | null;
  trial_scan_limit: number;
  subscription_status: string | null;
  subscription_product: string | null;
  billing_period: string | null;
  store: string | null;
  last_active_at: string | null;
  push_enabled: boolean;
  email_marketing_opt_in: boolean;
  email_suppressed: boolean;
  mrr_usd: number;
  ltv_usd: number;
  ai_cost_usd_total: number;
  meals_logged_7d: number;
  meals_logged_total: number;
  attribution_source: string | null;
};

interface Detail {
  profile: { id: string; email: string; display_name: string | null; role: string; status: string; plan: string; trial_scan_limit: number; timezone: string | null; created_at: string; plan_updated_at: string | null };
  facts: Facts | null;
  attribution: Record<string, string | null> | null;
  auth: { last_sign_in_at: string | null; email_confirmed_at: string | null; banned_until: string | null; provider: string | null } | null;
  counts: { openSupport: number; activeEnrollments: number };
  flows: Array<{ id: string; name: string; status: string }>;
  integrations: { revenuecatApi: boolean; email: boolean };
  isSelf: boolean;
}

type TabKey = "timeline" | "billing" | "messages" | "automations" | "support" | "ai";

interface PendingAction {
  action: UserActionName;
  payload?: Record<string, unknown>;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  typed?: string;
  reason?: boolean;
}

export default function User360Page() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { isOwner } = useOps();
  const [tab, setTab] = useState<TabKey>("timeline");
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [scans, setScans] = useState("25");
  const [flowId, setFlowId] = useState("");
  const [syncing, setSyncing] = useState(false);
  const detail = useOpsQuery<Detail>(["user", id, "detail"], `/api/ops/users/${id}`);

  const refresh = () => qc.invalidateQueries({ queryKey: ["ops", "user", id] });

  const run = async (p: PendingAction, reason: string) => {
    setBusy(true);
    try {
      const payload = { ...(p.payload ?? {}) };
      if (p.action === "extend_trial") payload.scans = Math.floor(Number(scans));
      if (p.action === "enroll") payload.flow_id = flowId;
      await api(`/api/ops/users/${id}`, { method: "POST", json: { action: p.action, ...payload, ...(reason ? { reason } : {}) } });
      toast.success(`${ACTION_LABEL[p.action]}: done`);
      setPending(null);
      if (p.action === "delete") {
        await qc.invalidateQueries({ queryKey: ["ops", "users"] });
        router.push("/users");
        return;
      }
      await refresh();
      await qc.invalidateQueries({ queryKey: ["ops", "users"] });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const syncRevenueCat = async () => {
    setSyncing(true);
    try {
      await api("/api/ops/billing/sync", { method: "POST", json: { user_id: id } });
      toast.success("Synced with RevenueCat");
      await refresh();
    } catch (e) {
      toast.error(e instanceof ApiError && e.status === 404 ? "RevenueCat sync isn't available yet." : errorMessage(e));
    } finally {
      setSyncing(false);
    }
  };

  if (detail.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40" />
        <Skeleton className="h-72" />
      </div>
    );
  }
  if (detail.error || !detail.data) {
    return (
      <>
        <BackLink />
        <ErrorNote error={detail.error ?? new Error("User not found.")} onRetry={() => detail.refetch()} />
      </>
    );
  }

  const d = detail.data;
  const p = d.profile;
  const f = d.facts;
  const plan = f?.plan ?? p.plan;
  const optedIn = f?.email_marketing_opt_in ?? true;
  const isTargetOwner = p.role === "super_admin";

  const actions: Array<{ key: string; show: boolean; node: ReactNode }> = [
    {
      key: "unsub",
      show: true,
      node: optedIn ? (
        <Button size="sm" variant="outline" onClick={() => setPending({ action: "unsubscribe", title: "Unsubscribe from marketing email?", body: "They'll stop getting marketing emails (automations and broadcasts). Transactional emails still send.", confirmLabel: "Unsubscribe" })}>
          <MailMinus className="h-4 w-4" aria-hidden /> Unsubscribe
        </Button>
      ) : (
        <Button size="sm" variant="outline" onClick={() => setPending({ action: "resubscribe", title: "Resubscribe to marketing email?", body: "Only do this when the user asked for it. They'll get marketing emails again.", confirmLabel: "Resubscribe", reason: true })}>
          <MailPlus className="h-4 w-4" aria-hidden /> Resubscribe
        </Button>
      ),
    },
    {
      key: "extend",
      show: isOwner,
      node: (
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            setPending({
              action: "extend_trial",
              title: "Extend the free trial",
              body: <ExtendBody current={p.trial_scan_limit} used={f?.scans_used ?? 0} scans={scans} setScans={setScans} plan={plan} />,
              confirmLabel: "Add scans",
              reason: true,
            })
          }
        >
          <Plus className="h-4 w-4" aria-hidden /> Extend trial
        </Button>
      ),
    },
    {
      key: "comp",
      show: isOwner,
      node:
        plan === "comp" ? (
          <Button size="sm" variant="outline" onClick={() => setPending({ action: "revoke_comp", title: "Revoke complimentary access?", body: "They go back to the free trial with the scans they've already used counting against their limit.", confirmLabel: "Revoke comp", danger: true, reason: true })}>
            <Gift className="h-4 w-4" aria-hidden /> Revoke comp
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setPending({ action: "grant_comp", title: "Grant complimentary access?", body: "Unlimited scans for free. Billing sync never overwrites comp.", confirmLabel: "Grant comp", reason: true })}>
            <Gift className="h-4 w-4" aria-hidden /> Grant comp
          </Button>
        ),
    },
    {
      key: "enroll",
      show: isOwner,
      node: (
        <Button
          size="sm"
          variant="outline"
          disabled={!d.flows.length}
          title={d.flows.length ? undefined : "No automation flows yet"}
          onClick={() => {
            setFlowId(d.flows.find((x) => x.status === "active")?.id ?? d.flows[0]?.id ?? "");
            setPending({ action: "enroll", title: "Enroll in an automation", body: <EnrollBody flows={d.flows} flowId={flowId} setFlowId={setFlowId} />, confirmLabel: "Enroll", reason: true });
          }}
        >
          <Workflow className="h-4 w-4" aria-hidden /> Enroll in flow
        </Button>
      ),
    },
    {
      key: "role",
      show: isOwner && !d.isSelf && !isTargetOwner,
      node: (
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            p.role === "staff"
              ? setPending({ action: "set_role", payload: { role: "user" }, title: "Remove staff access?", body: "They lose access to the admin. Their app account is unchanged.", confirmLabel: "Remove staff", danger: true, reason: true })
              : setPending({ action: "set_role", payload: { role: "staff" }, title: "Make this user staff?", body: "Staff can see dashboards, users and support, reply to tickets, resend transactional emails and unsubscribe users. No billing, automations, exports or settings.", confirmLabel: "Make staff", reason: true })
          }
        >
          <ShieldCheck className="h-4 w-4" aria-hidden /> {p.role === "staff" ? "Remove staff" : "Make staff"}
        </Button>
      ),
    },
    {
      key: "disable",
      show: isOwner && !d.isSelf,
      node:
        p.status === "disabled" ? (
          <Button size="sm" variant="outline" onClick={() => setPending({ action: "enable", title: "Enable this account?", body: "They can sign in and use the app again.", confirmLabel: "Enable", reason: true })}>
            <UserCheck className="h-4 w-4" aria-hidden /> Enable
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setPending({ action: "disable", title: "Disable this account?", body: "They're signed out everywhere and can't sign in until enabled. Nothing is deleted.", confirmLabel: "Disable", danger: true, reason: true })}>
            <Ban className="h-4 w-4" aria-hidden /> Disable
          </Button>
        ),
    },
    {
      key: "delete",
      show: isOwner && !d.isSelf,
      node: (
        <Button
          size="sm"
          variant="outline"
          className="text-danger"
          onClick={() =>
            setPending({
              action: "delete",
              payload: { confirm: "DELETE" },
              title: "Delete this account permanently?",
              body: `${p.email} and everything they've logged (meals, photos, weights, plans) are deleted for good. This can't be undone.`,
              confirmLabel: "Delete forever",
              danger: true,
              typed: "DELETE",
              reason: true,
            })
          }
        >
          <Trash2 className="h-4 w-4" aria-hidden /> Delete
        </Button>
      ),
    },
  ];

  return (
    <>
      <BackLink />
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate font-display text-2xl font-bold tracking-tight">{p.display_name || p.email}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-fg-muted">
            <span>{p.email}</span>
            <PlanTag plan={plan} />
            <SubStatusTag status={f?.subscription_status} />
            {p.status === "disabled" && <Tag tone="warning">Disabled</Tag>}
            {p.role !== "user" && <Tag tone="primary">{p.role === "super_admin" ? "Owner" : "Staff"}</Tag>}
            {f?.email_suppressed && <Tag tone="warning">Email suppressed</Tag>}
          </div>
        </div>
        {d.integrations.revenuecatApi && (
          <Button size="sm" variant="outline" loading={syncing} onClick={syncRevenueCat}>
            <RefreshCw className="h-4 w-4" aria-hidden /> Sync with RevenueCat
          </Button>
        )}
      </header>

      <Panel className="mb-4">
        {!f && <p className="mb-3 text-xs text-warning">Live facts unavailable (is the admin migration applied?). Showing the profile only.</p>}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Scans used" value={plan === "trial" ? `${fmtNum(f?.scans_used ?? 0)} / ${fmtNum(p.trial_scan_limit)}` : `${fmtNum(f?.scans_used ?? 0)} (unlimited)`} />
          <Stat label="Signed up" value={fmtDate(p.created_at)} />
          <Stat label="Last active" value={fmtRelative(f?.last_active_at ?? null)} />
          <Stat label="Last sign-in" value={fmtRelative(d.auth?.last_sign_in_at ?? null)} />
          <Stat label="Meals logged (7d / all)" value={`${fmtNum(f?.meals_logged_7d ?? 0)} / ${fmtNum(f?.meals_logged_total ?? 0)}`} />
          <Stat label="Time zone" value={p.timezone ?? "—"} />
          <Stat label="Subscription" value={f?.subscription_product ? `${f.billing_period ?? ""} ${f.store ? `· ${f.store.replace(/_/g, " ")}` : ""}`.trim() || f.subscription_product : "None"} />
          <Stat label="MRR / net revenue" value={`${fmtUsd(Number(f?.mrr_usd ?? 0))} / ${fmtUsd(Number(f?.ltv_usd ?? 0))}`} />
          <Stat label="AI cost" value={fmtUsd(Number(f?.ai_cost_usd_total ?? 0))} />
          <Stat label="Push" value={f?.push_enabled ? "Enabled" : "Off"} />
          <Stat label="Marketing email" value={optedIn ? "Subscribed" : "Unsubscribed"} />
          <Stat label="Acquisition" value={<Attribution a={d.attribution} fallback={f?.attribution_source ?? null} />} />
        </div>
        <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
          {actions.filter((a) => a.show).map((a) => (
            <span key={a.key}>{a.node}</span>
          ))}
          {!isOwner && <span className="self-center text-xs text-fg-subtle">Plan, account and automation actions are owner-only.</span>}
        </div>
      </Panel>

      <Tabs<TabKey>
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "timeline", label: "Timeline" },
          { value: "billing", label: "Billing" },
          { value: "messages", label: "Messages" },
          { value: "automations", label: <>Automations{d.counts.activeEnrollments ? ` (${d.counts.activeEnrollments})` : ""}</> },
          { value: "support", label: <>Support{d.counts.openSupport ? ` (${d.counts.openSupport})` : ""}</> },
          { value: "ai", label: "AI usage" },
        ]}
      />
      <div role="tabpanel">
        {tab === "timeline" && <TimelineTab id={id} />}
        {tab === "billing" && <BillingTab id={id} />}
        {tab === "messages" && <MessagesTab id={id} onResend={(m) => setPending({ action: "resend_message", payload: { message_id: m.id }, title: "Resend this message?", body: `“${m.subject ?? m.channel}” is sent to ${p.email} again.`, confirmLabel: "Resend" })} />}
        {tab === "automations" && <AutomationsTab id={id} canExit={isOwner} onExit={(e) => setPending({ action: "exit_enrollment", payload: { enrollment_id: e.id }, title: `Remove from “${e.flow_name}”?`, body: "They leave the flow now and get no further steps from it.", confirmLabel: "Remove from flow", danger: true, reason: true })} />}
        {tab === "support" && <SupportTab id={id} emailConfigured={d.integrations.email} />}
        {tab === "ai" && <AiTab id={id} />}
      </div>

      {pending && (
        <ConfirmDialog
          open
          title={pending.title}
          body={pending.action === "extend_trial" ? <ExtendBody current={p.trial_scan_limit} used={f?.scans_used ?? 0} scans={scans} setScans={setScans} plan={plan} /> : pending.action === "enroll" ? <EnrollBody flows={d.flows} flowId={flowId} setFlowId={setFlowId} /> : pending.body}
          confirmLabel={pending.confirmLabel}
          danger={pending.danger}
          typed={pending.typed}
          reason={pending.reason}
          loading={busy}
          onConfirm={(reason) => run(pending, reason)}
          onClose={() => setPending(null)}
        />
      )}
    </>
  );
}

function BackLink() {
  return (
    <Link href="/users" className="mb-3 inline-flex items-center gap-1 text-sm text-fg-muted hover:text-fg">
      <ArrowLeft className="h-4 w-4" aria-hidden /> Users
    </Link>
  );
}

function Attribution({ a, fallback }: { a: Record<string, string | null> | null; fallback: string | null }) {
  if (!a) return <span>{fallback ?? "Unknown"}</span>;
  const src = a.utm_source ?? a.referrer_host ?? "direct";
  const extra = [a.utm_medium, a.utm_campaign].filter(Boolean).join(" / ");
  return (
    <span title={[a.landing_path && `Landing: ${a.landing_path}`, a.blog_slug && `Blog: ${a.blog_slug}`, a.install_source && `Install: ${a.install_source}`].filter(Boolean).join("\n")}>
      {src}
      {extra && <span className="block truncate text-xs font-normal text-fg-muted">{extra}</span>}
    </span>
  );
}

function ExtendBody({ current, used, scans, setScans, plan }: { current: number; used: number; scans: string; setScans: (v: string) => void; plan: string }) {
  const n = Math.floor(Number(scans));
  const valid = Number.isFinite(n) && n >= 1 && n <= 10000;
  return (
    <div className="space-y-2">
      <p>
        Current limit {fmtNum(current)} scans, {fmtNum(used)} used.
        {plan !== "trial" && " They aren't on the trial right now; the new limit applies if they go back to it."}
      </p>
      <label className="block text-sm text-fg">
        <span className="font-medium">Scans to add</span>
        <Input type="number" min={1} max={10000} value={scans} onChange={(e) => setScans(e.target.value)} className="mt-1 h-10 rounded-xl" />
      </label>
      {valid ? <p className="text-xs">New limit: {fmtNum(Math.min(10000, current + n))}</p> : <p className="text-xs text-danger">Enter 1 to 10,000.</p>}
    </div>
  );
}

function EnrollBody({ flows, flowId, setFlowId }: { flows: Detail["flows"]; flowId: string; setFlowId: (v: string) => void }) {
  return (
    <div className="space-y-2">
      <p>The user starts the flow from its first step now, even if they wouldn&apos;t normally match its trigger. Only active flows accept new enrollments.</p>
      <label className="block text-sm text-fg">
        <span className="font-medium">Flow</span>
        <Select value={flowId} onChange={(e) => setFlowId(e.target.value)} className="mt-1 h-10 rounded-xl text-sm">
          {flows.map((fl) => (
            <option key={fl.id} value={fl.id}>
              {fl.name} ({fl.status})
            </option>
          ))}
        </Select>
      </label>
    </div>
  );
}

// ---- Tabs ------------------------------------------------------------------------------

interface TimelineEvent {
  id: number;
  name: string;
  label: string;
  props: Record<string, unknown>;
  source: string;
  occurred_at: string;
}

function TimelineTab({ id }: { id: string }) {
  const [page, setPage] = useState(1);
  const q = useOpsQuery<{ events: TimelineEvent[]; total: number }>(["user", id, "timeline", page], `/api/ops/users/${id}/timeline?page=${page}&limit=50`, { placeholderData: (p) => p });
  if (q.isLoading) return <Skeleton className="h-64" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data?.events.length) return <EmptyNote title="No events yet" body="Events appear as the user signs up, opens the app, scans and logs meals. Older activity shows once the event backfill has run." />;
  return (
    <Panel bodyClassName="p-0">
      <ol className="divide-y divide-line">
        {q.data.events.map((e) => (
          <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2 text-sm">
            <time className="w-40 shrink-0 text-xs tabular-nums text-fg-muted" dateTime={e.occurred_at}>
              {fmtDate(e.occurred_at, true)}
            </time>
            <span className="font-medium">{e.label}</span>
            <PropsLine props={e.props} />
            {e.source !== "server" && <span className="ml-auto text-xs text-fg-subtle">{e.source}</span>}
          </li>
        ))}
      </ol>
      <div className="px-4 pb-3">
        <Pager page={page} total={q.data.total} limit={50} onPage={setPage} />
      </div>
    </Panel>
  );
}

function PropsLine({ props }: { props: Record<string, unknown> }) {
  const entries = Object.entries(props).filter(([, v]) => v !== null && v !== "");
  if (!entries.length) return null;
  return (
    <span className="truncate text-xs text-fg-muted">
      {entries
        .slice(0, 6)
        .map(([k, v]) => `${k.replace(/_/g, " ")}: ${String(v)}`)
        .join(" · ")}
    </span>
  );
}

interface BillingData {
  subscriptions: Array<Record<string, unknown> & { id: string; store: string; product_id: string; status: string; billing_period: string | null; price_usd: number | null; current_period_end: string | null; will_renew: boolean; environment: string; purchased_at: string | null }>;
  transactions: Array<{ id: string; store: string | null; product_id: string | null; gross_usd: number; store_fee_usd: number; net_usd: number; is_refund: boolean; environment: string; occurred_at: string }>;
  revenuecatEvents: Array<{ id: string; type: string; environment: string | null; event_at: string | null; received_at: string; error: string | null }>;
}

function BillingTab({ id }: { id: string }) {
  const q = useOpsQuery<BillingData>(["user", id, "billing"], `/api/ops/users/${id}/billing`);
  if (q.isLoading) return <Skeleton className="h-64" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const b = q.data!;
  if (!b.subscriptions.length && !b.transactions.length && !b.revenuecatEvents.length) {
    return <EmptyNote title="No billing history" body="Subscriptions appear here once the native app links purchases to this account (Purchases.logIn with the user id) and RevenueCat sends webhooks." />;
  }
  return (
    <div className="space-y-4">
      <Panel title="Subscriptions" bodyClassName="p-0">
        <DataTable
          rows={b.subscriptions}
          rowKey={(r) => r.id}
          empty="No subscriptions."
          columns={[
            { key: "product_id", header: "Product", render: (r) => <span>{r.product_id} {r.environment !== "PRODUCTION" && <Tag>sandbox</Tag>}</span> },
            { key: "store", header: "Store", render: (r) => r.store.replace(/_/g, " ") },
            { key: "status", header: "Status", render: (r) => <SubStatusTag status={r.status} /> },
            { key: "price_usd", header: "Price", align: "right", render: (r) => (r.price_usd !== null ? `${fmtUsd(Number(r.price_usd))}${r.billing_period ? ` / ${r.billing_period}` : ""}` : "—") },
            { key: "current_period_end", header: "Renews / ends", render: (r) => `${fmtDate(r.current_period_end)}${r.will_renew ? "" : " (won't renew)"}` },
            { key: "purchased_at", header: "Purchased", render: (r) => fmtDate(r.purchased_at) },
          ]}
        />
      </Panel>
      <Panel title="Transactions" bodyClassName="p-0">
        <DataTable
          rows={b.transactions}
          rowKey={(r) => r.id}
          empty="No transactions."
          initialSort={{ key: "occurred_at", dir: "desc" }}
          columns={[
            { key: "occurred_at", header: "When", render: (r) => fmtDate(r.occurred_at, true) },
            { key: "product_id", header: "Product", render: (r) => <span>{r.product_id ?? "—"} {r.is_refund && <Tag tone="warning">refund</Tag>}</span> },
            { key: "gross_usd", header: "Gross", align: "right", render: (r) => fmtUsd(Number(r.gross_usd)) },
            { key: "store_fee_usd", header: "Store fee", align: "right", render: (r) => fmtUsd(Number(r.store_fee_usd)) },
            { key: "net_usd", header: "Net", align: "right", render: (r) => fmtUsd(Number(r.net_usd)) },
          ]}
        />
      </Panel>
      <Panel title="RevenueCat events" bodyClassName="p-0">
        <DataTable
          rows={b.revenuecatEvents}
          rowKey={(r) => r.id}
          empty="No RevenueCat events."
          columns={[
            { key: "received_at", header: "Received", render: (r) => fmtDate(r.received_at, true) },
            { key: "type", header: "Type", render: (r) => <code className="text-xs">{r.type}</code> },
            { key: "environment", header: "Environment", render: (r) => r.environment ?? "—" },
            { key: "error", header: "Processing", render: (r) => (r.error ? <span className="text-danger">{r.error}</span> : <span className="text-fg-muted">ok</span>) },
          ]}
        />
      </Panel>
    </div>
  );
}

interface MessageRow {
  id: string;
  channel: "email" | "push";
  category: string;
  subject: string | null;
  status: string;
  skip_reason: string | null;
  error: string | null;
  flow_name: string | null;
  broadcast_name: string | null;
  created_at: string;
  opened_at: string | null;
  clicked_at: string | null;
}

function MessagesTab({ id, onResend }: { id: string; onResend: (m: MessageRow) => void }) {
  const { isOwner } = useOps();
  const [page, setPage] = useState(1);
  const q = useOpsQuery<{ messages: MessageRow[]; total: number; preferences: { marketing_opt_in: boolean; source: string | null; updated_at: string | null } }>(["user", id, "messages", page], `/api/ops/users/${id}/messages?page=${page}&limit=50`, { placeholderData: (p) => p });
  if (q.isLoading) return <Skeleton className="h-64" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  const data = q.data!;
  return (
    <Panel
      bodyClassName="p-0"
      title="Emails and push"
      description={`Marketing email: ${data.preferences.marketing_opt_in ? "subscribed" : "unsubscribed"}${data.preferences.source ? ` (via ${data.preferences.source}${data.preferences.updated_at ? `, ${fmtDate(data.preferences.updated_at)}` : ""})` : ""}`}
    >
      <DataTable
        rows={data.messages}
        rowKey={(r) => r.id}
        empty="Nothing sent to this user yet."
        columns={[
          { key: "created_at", header: "When", render: (r) => <span className="whitespace-nowrap">{fmtDate(r.created_at, true)}</span> },
          { key: "channel", header: "Channel", render: (r) => <Tag>{r.channel}</Tag> },
          { key: "subject", header: "Message", render: (r) => <span>{r.subject ?? "—"}</span> },
          { key: "source", header: "From", render: (r) => <span className="text-fg-muted">{r.flow_name ?? r.broadcast_name ?? r.category}</span> },
          {
            key: "status",
            header: "Status",
            render: (r) => (
              <span title={r.error ?? r.skip_reason ?? undefined}>
                <Tag tone={["delivered", "opened", "clicked", "sent"].includes(r.status) ? "success" : ["bounced", "complained", "failed"].includes(r.status) ? "warning" : "neutral"}>{r.status}</Tag>
                {r.skip_reason && <span className="ml-1 text-xs text-fg-muted">{r.skip_reason.replace(/_/g, " ")}</span>}
              </span>
            ),
          },
          {
            key: "resend",
            header: "",
            render: (r) =>
              r.channel === "email" && r.category !== "test" && (isOwner || r.category === "transactional") ? (
                <Button size="sm" variant="ghost" className="h-8" onClick={() => onResend(r)}>
                  Resend
                </Button>
              ) : null,
          },
        ]}
      />
      <div className="px-4 pb-3">
        <Pager page={page} total={data.total} limit={50} onPage={setPage} />
      </div>
    </Panel>
  );
}

interface Enrollment {
  id: string;
  flow_id: string;
  flow_name: string;
  status: string;
  current_node: string | null;
  next_run_at: string | null;
  path: string[];
  entered_at: string;
  completed_at: string | null;
  exit_reason: string | null;
  steps: Array<{ node_id: string; outcome: string; branch: string | null; created_at: string }>;
}

function AutomationsTab({ id, canExit, onExit }: { id: string; canExit: boolean; onExit: (e: Enrollment) => void }) {
  const q = useOpsQuery<{ enrollments: Enrollment[] }>(["user", id, "automations"], `/api/ops/users/${id}/automations`);
  if (q.isLoading) return <Skeleton className="h-64" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data?.enrollments.length) return <EmptyNote title="Not in any automation" body="Enrollments appear when the user triggers an active flow or an owner enrolls them." />;
  return (
    <div className="space-y-3">
      {q.data.enrollments.map((e) => (
        <Panel
          key={e.id}
          title={
            <span className="flex items-center gap-2">
              <Link href={`/automations/${e.flow_id}`} className="hover:text-primary">
                {e.flow_name}
              </Link>
              <Tag tone={e.status === "active" ? "primary" : e.status === "goal_met" ? "success" : "neutral"}>{e.status.replace(/_/g, " ")}</Tag>
            </span>
          }
          description={`Entered ${fmtDate(e.entered_at, true)}${e.completed_at ? ` · ended ${fmtDate(e.completed_at, true)}` : ""}${e.exit_reason ? ` · ${e.exit_reason}` : ""}${e.status === "active" && e.next_run_at ? ` · next step ${fmtRelative(e.next_run_at).replace(" ago", "")}` : ""}`}
          actions={
            canExit && e.status === "active" ? (
              <Button size="sm" variant="outline" className="h-8" onClick={() => onExit(e)}>
                Remove
              </Button>
            ) : undefined
          }
        >
          {e.steps.length ? (
            <ol className="flex flex-wrap items-center gap-1 text-xs">
              {e.steps.map((s, i) => (
                <li key={i} className="flex items-center gap-1">
                  {i > 0 && <span className="text-fg-subtle">→</span>}
                  <span className="rounded-lg bg-muted px-2 py-0.5" title={fmtDate(s.created_at, true)}>
                    {s.node_id}: {s.outcome}
                    {s.branch ? ` (${s.branch})` : ""}
                  </span>
                </li>
              ))}
            </ol>
          ) : e.path.length ? (
            <p className="text-xs text-fg-muted">Path: {e.path.join(" → ")}</p>
          ) : (
            <p className="text-xs text-fg-muted">No steps run yet{e.current_node ? ` (waiting at ${e.current_node})` : ""}.</p>
          )}
        </Panel>
      ))}
    </div>
  );
}

function SupportTab({ id, emailConfigured }: { id: string; emailConfigured: boolean }) {
  const q = useOpsQuery<{ threads: SupportThreadData[] }>(["user", id, "support"], `/api/ops/users/${id}/support`);
  if (q.isLoading) return <Skeleton className="h-64" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data?.threads.length) return <EmptyNote title="No support messages" body="Messages this user sends from Profile → Feedback appear here." />;
  return (
    <div className="space-y-3">
      {q.data.threads.map((t) => (
        <SupportThread key={t.id} thread={t} emailConfigured={emailConfigured} invalidate={[["user", id], ["support"]]} />
      ))}
    </div>
  );
}

function AiTab({ id }: { id: string }) {
  const q = useOpsQuery<{ features: Array<{ feature: string; requests: number; successes: number; errors: number; cost_usd: number; last_at: string | null }>; totals: { requests: number; cost_usd: number } }>(["user", id, "ai"], `/api/ops/users/${id}/ai`);
  if (q.isLoading) return <Skeleton className="h-48" />;
  if (q.error) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data?.features.length) return <EmptyNote title="No AI usage" body="Scans, estimates and coach requests are counted here (counts and estimated cost only)." />;
  return (
    <Panel title={`${fmtNum(q.data.totals.requests)} AI requests · ${fmtUsd(q.data.totals.cost_usd)} estimated cost`} bodyClassName="p-0">
      <DataTable
        rows={q.data.features}
        rowKey={(r) => r.feature}
        initialSort={{ key: "requests", dir: "desc" }}
        columns={[
          { key: "feature", header: "Feature", render: (r) => r.feature },
          { key: "requests", header: "Requests", align: "right", render: (r) => fmtNum(r.requests) },
          { key: "successes", header: "Succeeded", align: "right", render: (r) => fmtNum(r.successes) },
          { key: "errors", header: "Errors", align: "right", render: (r) => fmtNum(r.errors) },
          { key: "cost_usd", header: "Est. cost", align: "right", render: (r) => fmtUsd(r.cost_usd, { cents: true }) },
          { key: "last_at", header: "Last used", render: (r) => fmtRelative(r.last_at) },
        ]}
      />
    </Panel>
  );
}
