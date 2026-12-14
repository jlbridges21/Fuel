"use client";
import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { rangeQuery, useOps, useOpsQuery } from "@/components/ops/context";
import { ConfirmDialog, CsvButton, DataTable, EmptyNote, ErrorNote, NotConfigured, OpsPageHeader, Panel, Stat, Tabs, type Column } from "@/components/ops/ui";
import { Button, Input, Select, Skeleton, Tag } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { fmtDate, fmtNum, fmtRelative, fmtUsd } from "@/lib/ops/format";

type TabKey = "subscriptions" | "transactions" | "unmatched" | "log";

interface Status {
  revenuecat: boolean;
  revenuecatApi: boolean;
  lastWebhookAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  counts: { events: number; unmatched: number; errors: number };
}

interface Page<T> {
  rows: T[];
  total: number;
  page: number;
  limit: number;
}

interface SubRow {
  id: string;
  user_id: string;
  email: string | null;
  store: string;
  product_id: string;
  status: string;
  billing_period: string | null;
  period_type: string;
  price_usd: number | null;
  price_local: number | null;
  currency: string | null;
  environment: string;
  current_period_end: string | null;
  will_renew: boolean;
  cancel_reason: string | null;
  updated_at: string;
}

interface TxRow {
  id: string;
  user_id: string | null;
  email: string | null;
  store: string | null;
  product_id: string | null;
  billing_period: string | null;
  gross_usd: number;
  store_fee_usd: number;
  net_usd: number;
  is_refund: boolean;
  environment: string;
  occurred_at: string;
}

interface EventRow {
  id: string;
  type: string;
  app_user_id: string | null;
  original_app_user_id: string | null;
  user_id: string | null;
  email: string | null;
  matched: boolean;
  environment: string | null;
  event_at: string | null;
  received_at: string;
  processed_at: string | null;
  error: string | null;
  product_id: string | null;
  store: string | null;
  price_usd: string | null;
  currency: string | null;
}

const STATUS_TONE: Record<string, "success" | "warning" | "neutral" | "primary"> = {
  active: "success",
  trialing: "primary",
  in_grace: "warning",
  billing_issue: "warning",
  cancelled_pending: "warning",
  paused: "neutral",
  expired: "neutral",
  refunded: "neutral",
};
const STORE_LABEL: Record<string, string> = { app_store: "App Store", play_store: "Google Play", stripe: "Stripe", promotional: "Promotional", amazon: "Amazon", mac_app_store: "Mac App Store", other: "Other" };
const human = (s: string | null | undefined) => (s ? s.replace(/_/g, " ") : "—");
const qs = (o: Record<string, string | number | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== "") p.set(k, String(v));
  return p.toString();
};

function UserLink({ id, email }: { id: string | null; email: string | null }) {
  if (!id) return <span className="text-fg-subtle">—</span>;
  return (
    <Link href={`/users/${id}`} className="font-medium text-primary hover:underline" onClick={(e) => e.stopPropagation()}>
      {email ?? id.slice(0, 8)}
    </Link>
  );
}

function EnvTag({ env }: { env: string | null }) {
  return env === "SANDBOX" ? <Tag tone="warning">sandbox</Tag> : <Tag>production</Tag>;
}

function Filter({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <label htmlFor={id} className="flex flex-col gap-1 text-xs font-medium text-fg-muted">
      {label}
      {children}
    </label>
  );
}
const ctl = "h-9 rounded-xl px-3 text-sm";

function Pager({ page, total, limit, onPage }: { page: number; total: number; limit: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (total <= limit) return <div className="mt-2 text-xs text-fg-subtle">{fmtNum(total)} total</div>;
  return (
    <div className="mt-3 flex items-center justify-between text-xs text-fg-muted">
      <span>
        {fmtNum(total)} total · page {page} of {pages}
      </span>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}

export default function BillingPage() {
  const [tab, setTab] = useState<TabKey>("subscriptions");
  const status = useOpsQuery<Status>(["billing-status"], "/api/ops/billing/status");
  const s = status.data;

  return (
    <div>
      <OpsPageHeader title="Billing" description="Subscriptions, payments and the raw RevenueCat webhook feed. Sandbox purchases are labelled and never count as revenue." />
      {s && !s.revenuecat && (
        <NotConfigured what="RevenueCat webhook" env="REVENUECAT_WEBHOOK_AUTH">
          Webhook URL: <code className="rounded bg-muted px-1 py-0.5 text-xs">https://admin.pointandeat.com/api/webhooks/revenuecat</code> (any app host works).
        </NotConfigured>
      )}
      {status.isError && <ErrorNote error={status.error} onRetry={() => status.refetch()} />}
      <Panel className="mb-4" bodyClassName="grid grid-cols-2 gap-4 p-4 md:grid-cols-5">
        {status.isLoading || !s ? (
          <Skeleton className="col-span-full h-10" />
        ) : (
          <>
            <Stat label="Webhook" value={s.revenuecat ? <Tag tone="success">configured</Tag> : <Tag tone="warning">not configured</Tag>} />
            <Stat label="Sync API" value={s.revenuecatApi ? <Tag tone="success">configured</Tag> : <Tag>not set (optional)</Tag>} />
            <Stat label="Last webhook" value={s.lastWebhookAt ? <span title={fmtDate(s.lastWebhookAt, true)}>{fmtRelative(s.lastWebhookAt)}</span> : "never"} />
            <Stat label="Unmatched events" value={<span className={s.counts.unmatched ? "text-warning" : undefined}>{fmtNum(s.counts.unmatched)}</span>} />
            <Stat label="Events with errors" value={<span className={s.counts.errors ? "text-danger" : undefined} title={s.lastError ?? undefined}>{fmtNum(s.counts.errors)}</span>} />
          </>
        )}
      </Panel>

      <Tabs<TabKey>
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "subscriptions", label: "Subscriptions" },
          { value: "transactions", label: "Transactions" },
          { value: "unmatched", label: `Unmatched events${s?.counts.unmatched ? ` (${s.counts.unmatched})` : ""}` },
          { value: "log", label: "Webhook log" },
        ]}
      />
      {tab === "subscriptions" && <SubscriptionsTab syncEnabled={Boolean(s?.revenuecatApi)} />}
      {tab === "transactions" && <TransactionsTab />}
      {tab === "unmatched" && <UnmatchedTab />}
      {tab === "log" && <LogTab />}
    </div>
  );
}

function SubscriptionsTab({ syncEnabled }: { syncEnabled: boolean }) {
  const { isOwner } = useOps();
  const qc = useQueryClient();
  const [f, setF] = useState({ status: "", store: "", environment: "PRODUCTION", q: "" });
  const [page, setPage] = useState(1);
  const [syncing, setSyncing] = useState<SubRow | null>(null);
  const [busy, setBusy] = useState(false);
  const query = qs({ ...f, page, limit: 50 });
  const r = useOpsQuery<Page<SubRow>>(["billing-subs", query], `/api/ops/billing/subscriptions?${query}`);
  const set = (k: keyof typeof f) => (v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setPage(1);
  };

  const columns: Column<SubRow>[] = [
    { key: "email", header: "User", render: (x) => <UserLink id={x.user_id} email={x.email} /> },
    { key: "status", header: "Status", render: (x) => <Tag tone={STATUS_TONE[x.status] ?? "neutral"}>{human(x.status)}</Tag> },
    { key: "product_id", header: "Product", render: (x) => <span className="font-mono text-xs">{x.product_id}</span> },
    { key: "billing_period", header: "Period", render: (x) => human(x.billing_period) + (x.period_type !== "normal" ? ` (${x.period_type})` : "") },
    { key: "store", header: "Store", render: (x) => STORE_LABEL[x.store] ?? x.store },
    { key: "price_usd", header: "Price", align: "right", render: (x) => (x.price_usd !== null ? fmtUsd(Number(x.price_usd), { cents: true }) + (x.currency && x.currency !== "USD" && x.price_local !== null ? ` (${x.price_local} ${x.currency})` : "") : "—") },
    { key: "current_period_end", header: "Period ends", render: (x) => fmtDate(x.current_period_end) },
    { key: "will_renew", header: "Renews", render: (x) => (x.will_renew ? "yes" : x.cancel_reason ? `no · ${human(x.cancel_reason.toLowerCase())}` : "no") },
    { key: "environment", header: "Env", render: (x) => <EnvTag env={x.environment} /> },
    ...(isOwner && syncEnabled
      ? [
          {
            key: "sync",
            header: "",
            render: (x: SubRow) => (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Sync ${x.email ?? x.user_id} from RevenueCat`}
                onClick={(e) => {
                  e.stopPropagation();
                  setSyncing(x);
                }}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Sync now
              </Button>
            ),
          } satisfies Column<SubRow>,
        ]
      : []),
  ];

  async function sync(reason: string) {
    if (!syncing) return;
    setBusy(true);
    try {
      const res = await api<{ subscriptions: number; planBefore: string | null; planAfter: string | null; note?: string }>("/api/ops/billing/sync", { method: "POST", json: { user_id: syncing.user_id, reason } });
      toast.success(res.note ?? `Synced ${res.subscriptions} subscription${res.subscriptions === 1 ? "" : "s"}. Plan: ${res.planBefore} → ${res.planAfter}.`);
      setSyncing(null);
      await qc.invalidateQueries({ queryKey: ["ops", "billing-subs"] });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title="Subscriptions"
      description="One row per store subscription. Status follows RevenueCat events."
      actions={<CsvButton href={`/api/ops/billing/subscriptions?${qs(f)}`} />}
    >
      <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Filter label="Search email" id="sub-q">
          <Input id="sub-q" className={ctl} value={f.q} onChange={(e) => set("q")(e.target.value)} placeholder="name@example.com" />
        </Filter>
        <Filter label="Status" id="sub-status">
          <Select id="sub-status" className={ctl} value={f.status} onChange={(e) => set("status")(e.target.value)}>
            <option value="">All statuses</option>
            {Object.keys(STATUS_TONE).map((k) => (
              <option key={k} value={k}>
                {human(k)}
              </option>
            ))}
          </Select>
        </Filter>
        <Filter label="Store" id="sub-store">
          <Select id="sub-store" className={ctl} value={f.store} onChange={(e) => set("store")(e.target.value)}>
            <option value="">All stores</option>
            {Object.entries(STORE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Filter>
        <Filter label="Environment" id="sub-env">
          <Select id="sub-env" className={ctl} value={f.environment} onChange={(e) => set("environment")(e.target.value)}>
            <option value="PRODUCTION">Production</option>
            <option value="SANDBOX">Sandbox</option>
            <option value="all">Both</option>
          </Select>
        </Filter>
      </div>
      {r.isError ? (
        <ErrorNote error={r.error} onRetry={() => r.refetch()} />
      ) : r.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <>
          <DataTable rows={r.data?.rows ?? []} columns={columns} rowKey={(x) => x.id} dense empty={<EmptyNote title="No subscriptions" body="Subscriptions appear when RevenueCat sends a purchase for a signed-in user." />} />
          {r.data && <Pager page={page} total={r.data.total} limit={r.data.limit} onPage={setPage} />}
        </>
      )}
      <ConfirmDialog
        open={syncing !== null}
        title="Sync from RevenueCat?"
        body={
          <>
            Re-pulls {syncing?.email ?? "this user"}&apos;s subscriber record and updates their subscriptions and plan. Comp plans are never changed and no revenue is created.
          </>
        }
        confirmLabel="Sync now"
        reason
        loading={busy}
        onConfirm={sync}
        onClose={() => setSyncing(null)}
      />
    </Panel>
  );
}

function TransactionsTab() {
  const { range } = useOps();
  const [f, setF] = useState({ kind: "all", environment: "PRODUCTION", store: "", q: "" });
  const [page, setPage] = useState(1);
  const base = `${rangeQuery(range)}&${qs(f)}`;
  const query = `${base}&${qs({ page, limit: 50 })}`;
  const r = useOpsQuery<Page<TxRow>>(["billing-tx", query], `/api/ops/billing/transactions?${query}`);
  const set = (k: keyof typeof f) => (v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setPage(1);
  };
  const columns: Column<TxRow>[] = [
    { key: "occurred_at", header: "When", render: (x) => fmtDate(x.occurred_at, true) },
    { key: "email", header: "User", render: (x) => <UserLink id={x.user_id} email={x.email} /> },
    { key: "kind", header: "Type", sortValue: (x) => (x.is_refund ? 1 : 0), render: (x) => (x.is_refund ? <Tag tone="warning">refund</Tag> : <Tag tone="success">payment</Tag>) },
    { key: "product_id", header: "Product", render: (x) => <span className="font-mono text-xs">{x.product_id ?? "—"}</span> },
    { key: "store", header: "Store", render: (x) => (x.store ? (STORE_LABEL[x.store] ?? x.store) : "—") },
    { key: "gross_usd", header: "Gross", align: "right", sortValue: (x) => Number(x.gross_usd), render: (x) => fmtUsd(Number(x.gross_usd), { cents: true }) },
    { key: "store_fee_usd", header: "Store fee", align: "right", sortValue: (x) => Number(x.store_fee_usd), render: (x) => fmtUsd(Number(x.store_fee_usd), { cents: true }) },
    { key: "net_usd", header: "Net", align: "right", sortValue: (x) => Number(x.net_usd), render: (x) => <span className={Number(x.net_usd) < 0 ? "text-danger" : undefined}>{fmtUsd(Number(x.net_usd), { cents: true })}</span> },
    { key: "environment", header: "Env", render: (x) => <EnvTag env={x.environment} /> },
  ];
  return (
    <Panel title="Transactions" description="Payments and refunds in the selected date range. USD as reported by RevenueCat; store fee from Settings unless RevenueCat sent the exact take-home." actions={<CsvButton href={`/api/ops/billing/transactions?${base}`} />}>
      <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Filter label="Search email" id="tx-q">
          <Input id="tx-q" className={ctl} value={f.q} onChange={(e) => set("q")(e.target.value)} placeholder="name@example.com" />
        </Filter>
        <Filter label="Type" id="tx-kind">
          <Select id="tx-kind" className={ctl} value={f.kind} onChange={(e) => set("kind")(e.target.value)}>
            <option value="all">Payments and refunds</option>
            <option value="payments">Payments only</option>
            <option value="refunds">Refunds only</option>
          </Select>
        </Filter>
        <Filter label="Store" id="tx-store">
          <Select id="tx-store" className={ctl} value={f.store} onChange={(e) => set("store")(e.target.value)}>
            <option value="">All stores</option>
            {Object.entries(STORE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Filter>
        <Filter label="Environment" id="tx-env">
          <Select id="tx-env" className={ctl} value={f.environment} onChange={(e) => set("environment")(e.target.value)}>
            <option value="PRODUCTION">Production</option>
            <option value="SANDBOX">Sandbox</option>
            <option value="all">Both</option>
          </Select>
        </Filter>
      </div>
      {r.isError ? (
        <ErrorNote error={r.error} onRetry={() => r.refetch()} />
      ) : r.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <>
          <DataTable rows={r.data?.rows ?? []} columns={columns} rowKey={(x) => x.id} dense empty={<EmptyNote title="No transactions in this period" body="Payments appear when RevenueCat reports a purchase or renewal." />} />
          {r.data && <Pager page={page} total={r.data.total} limit={r.data.limit} onPage={setPage} />}
        </>
      )}
    </Panel>
  );
}

function UnmatchedTab() {
  const { isOwner } = useOps();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<EventRow | null>(null);
  const [who, setWho] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const query = qs({ page, limit: 50 });
  const r = useOpsQuery<Page<EventRow>>(["billing-unmatched", query], `/api/ops/billing/unmatched?${query}`);
  const whoValid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(who.trim()) || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(who.trim());

  async function attach(reason: string) {
    if (!target) return;
    setBusy(true);
    const v = who.trim();
    try {
      const res = await api<{ status: string; error?: string }>("/api/ops/billing/match-event", { method: "POST", json: { event_id: target.id, ...(v.includes("@") ? { email: v } : { user_id: v }), reason } });
      if (res.status === "error") toast.error(`Attached, but applying failed: ${res.error ?? "unknown error"}`);
      else toast.success("Event attached and applied.");
      setTarget(null);
      setWho("");
      setConfirming(false);
      await qc.invalidateQueries({ queryKey: ["ops"] });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const columns: Column<EventRow>[] = [
    { key: "received_at", header: "Received", render: (x) => fmtDate(x.received_at, true) },
    { key: "type", header: "Type", render: (x) => <span className="font-mono text-xs">{x.type}</span> },
    { key: "app_user_id", header: "RevenueCat user", render: (x) => <span className="break-all font-mono text-xs">{x.app_user_id ?? x.original_app_user_id ?? "—"}</span> },
    { key: "product_id", header: "Product", render: (x) => <span className="font-mono text-xs">{x.product_id ?? "—"}</span> },
    { key: "price_usd", header: "Price (USD)", align: "right", render: (x) => (x.price_usd !== null && x.price_usd !== undefined ? fmtUsd(Number(x.price_usd), { cents: true }) : "—") },
    { key: "environment", header: "Env", render: (x) => <EnvTag env={x.environment} /> },
    ...(isOwner
      ? [
          {
            key: "attach",
            header: "",
            render: (x: EventRow) => (
              <Button
                size="sm"
                variant="outline"
                onClick={(e) => {
                  e.stopPropagation();
                  setTarget(x);
                  setWho("");
                }}
              >
                Attach to user
              </Button>
            ),
          } satisfies Column<EventRow>,
        ]
      : []),
  ];

  return (
    <Panel title="Unmatched events" description="RevenueCat events whose app user id isn't one of our accounts — usually a purchase made before the app called Purchases.logIn(userId). They are stored and change nothing until attached.">
      {target && isOwner && (
        <div className="mb-4 rounded-xl border border-line bg-muted/50 p-3">
          <div className="text-sm font-medium">
            Attach <span className="font-mono text-xs">{target.type}</span> ({target.id}) to a user
          </div>
          <form
            className="mt-2 flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (whoValid) setConfirming(true);
            }}
          >
            <label htmlFor="attach-who" className="flex min-w-64 flex-1 flex-col gap-1 text-xs font-medium text-fg-muted">
              User email or user ID
              <Input id="attach-who" className={ctl} value={who} onChange={(e) => setWho(e.target.value)} placeholder="name@example.com" autoFocus />
            </label>
            <Button type="submit" size="sm" disabled={!whoValid}>
              Continue
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setTarget(null)}>
              Cancel
            </Button>
          </form>
        </div>
      )}
      {r.isError ? (
        <ErrorNote error={r.error} onRetry={() => r.refetch()} />
      ) : r.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <>
          <DataTable rows={r.data?.rows ?? []} columns={columns} rowKey={(x) => x.id} dense empty={<EmptyNote title="Nothing unmatched" body="Every RevenueCat event so far belongs to a known user." />} />
          {r.data && <Pager page={page} total={r.data.total} limit={r.data.limit} onPage={setPage} />}
        </>
      )}
      <ConfirmDialog
        open={confirming && target !== null}
        title="Attach this event?"
        body={
          <>
            The {target?.type} event will be linked to <strong>{who.trim()}</strong> and applied: their subscription, revenue and plan update as if RevenueCat had sent it for them. Comp plans are never changed.
          </>
        }
        confirmLabel="Attach and apply"
        reason
        loading={busy}
        onConfirm={attach}
        onClose={() => setConfirming(false)}
      />
    </Panel>
  );
}

function LogTab() {
  const [f, setF] = useState({ matched: "all", environment: "all", errors: "", type: "" });
  const [page, setPage] = useState(1);
  const query = qs({ ...f, page, limit: 50 });
  const r = useOpsQuery<Page<EventRow>>(["billing-log", query], `/api/ops/billing/events?${query}`);
  const set = (k: keyof typeof f) => (v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setPage(1);
  };
  const columns: Column<EventRow>[] = [
    { key: "received_at", header: "Received", render: (x) => fmtDate(x.received_at, true) },
    { key: "type", header: "Type", render: (x) => <span className="font-mono text-xs">{x.type}</span> },
    { key: "environment", header: "Env", render: (x) => <EnvTag env={x.environment} /> },
    { key: "matched", header: "User", sortValue: (x) => (x.matched ? 1 : 0), render: (x) => (x.matched ? <UserLink id={x.user_id} email={x.email} /> : <Tag tone="warning">unmatched</Tag>) },
    { key: "product_id", header: "Product", render: (x) => <span className="font-mono text-xs">{x.product_id ?? "—"}</span> },
    { key: "processed_at", header: "Processed", render: (x) => (x.processed_at ? fmtRelative(x.processed_at) : <span className="text-fg-subtle">pending</span>) },
    { key: "error", header: "Error", render: (x) => (x.error ? <span className="text-xs text-danger">{x.error}</span> : <span className="text-fg-subtle">—</span>) },
  ];
  return (
    <Panel title="Webhook log" description="Every RevenueCat webhook received (newest first). Duplicates are ignored by event id.">
      <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Filter label="Type" id="log-type">
          <Select id="log-type" className={ctl} value={f.type} onChange={(e) => set("type")(e.target.value)}>
            <option value="">All types</option>
            {["INITIAL_PURCHASE", "RENEWAL", "CANCELLATION", "UNCANCELLATION", "NON_RENEWING_PURCHASE", "EXPIRATION", "BILLING_ISSUE", "PRODUCT_CHANGE", "SUBSCRIPTION_PAUSED", "SUBSCRIPTION_EXTENDED", "TRANSFER", "TEMPORARY_ENTITLEMENT_GRANT", "TEST"].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </Filter>
        <Filter label="Matched" id="log-matched">
          <Select id="log-matched" className={ctl} value={f.matched} onChange={(e) => set("matched")(e.target.value)}>
            <option value="all">All</option>
            <option value="true">Matched</option>
            <option value="false">Unmatched</option>
          </Select>
        </Filter>
        <Filter label="Environment" id="log-env">
          <Select id="log-env" className={ctl} value={f.environment} onChange={(e) => set("environment")(e.target.value)}>
            <option value="all">Both</option>
            <option value="PRODUCTION">Production</option>
            <option value="SANDBOX">Sandbox</option>
          </Select>
        </Filter>
        <Filter label="Errors" id="log-errors">
          <Select id="log-errors" className={ctl} value={f.errors} onChange={(e) => set("errors")(e.target.value)}>
            <option value="">All events</option>
            <option value="true">Only with errors</option>
          </Select>
        </Filter>
      </div>
      {r.isError ? (
        <ErrorNote error={r.error} onRetry={() => r.refetch()} />
      ) : r.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <>
          <DataTable rows={r.data?.rows ?? []} columns={columns} rowKey={(x) => x.id} dense empty={<EmptyNote title="No webhooks received yet" body="Send a test event from RevenueCat → Integrations → Webhooks to check the connection." />} />
          {r.data && <Pager page={page} total={r.data.total} limit={r.data.limit} onPage={setPage} />}
        </>
      )}
    </Panel>
  );
}
