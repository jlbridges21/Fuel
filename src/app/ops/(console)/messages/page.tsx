"use client";
import { useQueryClient } from "@tanstack/react-query";
import { RotateCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { rangeQuery, useOps, useRangeQuery } from "@/components/ops/context";
import { ConfirmDialog, CsvButton, DataTable, EmptyNote, ErrorNote, KpiGrid, KpiTile, NotConfigured, OpsPageHeader, Panel, Tabs, type Column } from "@/components/ops/ui";
import { Button, Input, Select, Skeleton, Tag } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { fmtDate, fmtNum, fmtPct, pctChange } from "@/lib/ops/format";
import { SKIP_REASON_LABELS, emptyFunnel, rates, type Funnel, type MessageRow } from "@/lib/ops/messaging/stats";

interface StatsResponse {
  range: { label: string };
  config: { email: boolean; emailWebhook: boolean; postalAddress: boolean; push: boolean; lastWebhookAt: string | null };
  totals: { email: Funnel; push: Funnel };
  prevTotals: { email: Funnel; push: Funnel } | null;
  flows: Array<{ id: string; name: string; status: string; funnel: Funnel; enrolled: number; goalMet: number; active: number; conversionRate: number | null }>;
  broadcasts: Array<{ id: string; name: string; status: string; channel: string; recipients_count: number | null; sent_count: number; scheduled_at: string | null; funnel: Funnel }>;
  nodes: Array<{ flow_id: string; flow_name: string; node_id: string; channel: string; sent: number; delivered: number; opened: number; clicked: number; bounced: number; complained: number; unsubscribed: number; skipped: number }>;
  branches: Array<{ flow_id: string; flow_name: string; node_id: string; branch: string; entered: number; goal_met: number; conversionRate: number | null }>;
}

interface LogResponse {
  rows: MessageRow[];
  total: number;
  page: number;
  pageSize: number;
}

const STATUS_TONE: Record<string, "neutral" | "primary" | "success" | "warning"> = {
  queued: "neutral",
  sent: "primary",
  delivered: "success",
  opened: "success",
  clicked: "success",
  bounced: "warning",
  complained: "warning",
  failed: "warning",
  skipped: "neutral",
};

export default function MessagesPage() {
  const { range } = useOps();
  const stats = useRangeQuery<StatsResponse>("messages-stats", "/api/ops/messages/stats");
  const [tab, setTab] = useState<"flows" | "steps" | "branches" | "broadcasts">("flows");
  const s = stats.data;
  const email = s?.totals.email ?? emptyFunnel();
  const push = s?.totals.push ?? emptyFunnel();
  const prevEmail = s?.prevTotals?.email ?? null;
  const r = rates(email);
  const pr = prevEmail ? rates(prevEmail) : null;
  const loading = stats.isLoading;
  const ch = (a: number | null | undefined, b: number | null | undefined) => (s?.prevTotals ? pctChange(a ?? null, b ?? null) : null);

  return (
    <div>
      <OpsPageHeader title="Email & push" description={s ? `${s.range.label}. Counted by when each message was created.` : "Delivery and engagement for every flow and broadcast."} />
      {s && !s.config.email && <NotConfigured what="sending email" env={["RESEND_API_KEY", "EMAIL_FROM"]}>Until then every email is logged as skipped (not configured).</NotConfigured>}
      {s && !s.config.emailWebhook && <NotConfigured what="delivery tracking" env="RESEND_WEBHOOK_SECRET">Without the Resend webhook, delivered/opened/clicked/bounced stay at zero. Point it at /api/webhooks/resend.</NotConfigured>}
      {s && !s.config.postalAddress && <NotConfigured what="marketing footer address" env="COMPANY_POSTAL_ADDRESS">Marketing emails are blocked until it&apos;s set.</NotConfigured>}
      {s && !s.config.push && <NotConfigured what="web push" env={["NEXT_PUBLIC_VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"]} />}
      {stats.isError && <ErrorNote error={stats.error} onRetry={() => stats.refetch()} />}

      <KpiGrid>
        <KpiTile label="Emails sent" value={fmtNum(email.sent)} delta={ch(email.sent, prevEmail?.sent)} loading={loading} hint={email.skipped ? `${fmtNum(email.skipped)} skipped` : undefined} />
        <KpiTile label="Delivered" value={fmtPct(r.deliveryRate)} delta={ch(r.deliveryRate, pr?.deliveryRate)} loading={loading} hint={`${fmtNum(email.delivered)} emails`} />
        <KpiTile label="Open rate" value={fmtPct(r.openRate)} delta={ch(r.openRate, pr?.openRate)} loading={loading} hint="Apple Mail inflates opens" />
        <KpiTile label="Click rate" value={fmtPct(r.clickRate)} delta={ch(r.clickRate, pr?.clickRate)} loading={loading} hint={`${fmtNum(email.clicked)} clicks`} />
        <KpiTile label="Bounced" value={fmtNum(email.bounced)} delta={ch(email.bounced, prevEmail?.bounced)} goodWhenUp={false} loading={loading} hint={fmtPct(r.bounceRate)} />
        <KpiTile label="Spam complaints" value={fmtNum(email.complained)} delta={ch(email.complained, prevEmail?.complained)} goodWhenUp={false} loading={loading} hint={fmtPct(r.complaintRate, 2)} />
        <KpiTile label="Unsubscribed" value={fmtNum(email.unsubscribed)} delta={ch(email.unsubscribed, prevEmail?.unsubscribed)} goodWhenUp={false} loading={loading} />
        <KpiTile label="Push sent" value={fmtNum(push.sent)} delta={ch(push.sent, s?.prevTotals?.push.sent)} loading={loading} hint={push.skipped ? `${fmtNum(push.skipped)} skipped` : undefined} />
      </KpiGrid>

      <Panel className="mt-6" title="Performance" description="Goal conversions count enrollments that started in this range and reached the flow's goal." bodyClassName="p-0">
        <div className="px-4 pt-3">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { value: "flows", label: "Flows" },
              { value: "steps", label: "Flow steps" },
              { value: "branches", label: "Branches" },
              { value: "broadcasts", label: "Broadcasts" },
            ]}
          />
        </div>
        {loading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : tab === "flows" ? (
          <FlowsTable rows={s?.flows ?? []} />
        ) : tab === "steps" ? (
          <StepsTable rows={s?.nodes ?? []} />
        ) : tab === "branches" ? (
          <BranchesTable rows={s?.branches ?? []} />
        ) : (
          <BroadcastsTable rows={s?.broadcasts ?? []} />
        )}
      </Panel>

      <MessageLog flows={s?.flows ?? []} broadcasts={s?.broadcasts ?? []} csvBase={`/api/ops/messages?${rangeQuery(range)}`} />
    </div>
  );
}

const funnelCols = <T extends { funnel: Funnel }>(): Column<T>[] => [
  { key: "sent", header: "Sent", align: "right", sortValue: (r) => r.funnel.sent, render: (r) => fmtNum(r.funnel.sent) },
  { key: "delivered", header: "Delivered", align: "right", sortValue: (r) => r.funnel.delivered, render: (r) => fmtNum(r.funnel.delivered) },
  { key: "opened", header: "Opened", align: "right", sortValue: (r) => r.funnel.opened, render: (r) => <RateCell n={r.funnel.opened} rate={rates(r.funnel).openRate} /> },
  { key: "clicked", header: "Clicked", align: "right", sortValue: (r) => r.funnel.clicked, render: (r) => <RateCell n={r.funnel.clicked} rate={rates(r.funnel).clickRate} /> },
  { key: "bounced", header: "Bounced", align: "right", sortValue: (r) => r.funnel.bounced, render: (r) => fmtNum(r.funnel.bounced) },
  { key: "complained", header: "Spam", align: "right", sortValue: (r) => r.funnel.complained, render: (r) => fmtNum(r.funnel.complained) },
  { key: "unsubscribed", header: "Unsub.", align: "right", sortValue: (r) => r.funnel.unsubscribed, render: (r) => fmtNum(r.funnel.unsubscribed) },
];

function RateCell({ n, rate }: { n: number; rate: number | null }) {
  return (
    <span>
      {fmtNum(n)} <span className="text-xs text-fg-subtle">{rate !== null ? fmtPct(rate) : ""}</span>
    </span>
  );
}

function FlowsTable({ rows }: { rows: StatsResponse["flows"] }) {
  if (!rows.length) return <div className="p-4"><EmptyNote title="No automation flows yet" body="Flows appear here once they exist. Seeded flows start paused, so nothing sends until an owner activates one." /></div>;
  const cols: Column<StatsResponse["flows"][number]>[] = [
    { key: "name", header: "Flow", render: (f) => <Link href={`/automations/${f.id}`} className="font-medium hover:underline">{f.name}</Link> },
    { key: "status", header: "Status", render: (f) => <Tag tone={f.status === "active" ? "success" : "neutral"}>{f.status}</Tag> },
    ...funnelCols<StatsResponse["flows"][number]>(),
    { key: "enrolled", header: "Enrolled", align: "right", render: (f) => fmtNum(f.enrolled) },
    { key: "goalMet", header: "Goal met", align: "right", render: (f) => fmtNum(f.goalMet) },
    { key: "conversionRate", header: "Conversion", align: "right", sortValue: (f) => f.conversionRate ?? -1, render: (f) => fmtPct(f.conversionRate) },
  ];
  return <DataTable rows={rows} columns={cols} rowKey={(f) => f.id} initialSort={{ key: "sent", dir: "desc" }} dense />;
}

function StepsTable({ rows }: { rows: StatsResponse["nodes"] }) {
  if (!rows.length) return <div className="p-4"><EmptyNote title="No flow messages in this range" body="Each send step of an active flow shows up here with its delivery funnel." /></div>;
  const data = rows.map((n) => ({ ...n, key: `${n.flow_id}:${n.node_id}:${n.channel}`, funnel: { ...emptyFunnel(), ...n, total: n.sent } as Funnel }));
  const cols: Column<(typeof data)[number]>[] = [
    { key: "flow_name", header: "Flow" },
    { key: "node_id", header: "Step", render: (n) => <code className="text-xs">{n.node_id}</code> },
    { key: "channel", header: "Channel", render: (n) => <Tag>{n.channel}</Tag> },
    ...funnelCols<(typeof data)[number]>(),
    { key: "skipped", header: "Skipped", align: "right", render: (n) => fmtNum(n.skipped) },
  ];
  return <DataTable rows={data} columns={cols} rowKey={(n) => n.key} dense />;
}

function BranchesTable({ rows }: { rows: StatsResponse["branches"] }) {
  if (!rows.length) return <div className="p-4"><EmptyNote title="No branch data yet" body="When users pass an if/else step, each branch's goal conversion rate shows here." /></div>;
  const cols: Column<StatsResponse["branches"][number]>[] = [
    { key: "flow_name", header: "Flow" },
    { key: "node_id", header: "Step", render: (b) => <code className="text-xs">{b.node_id}</code> },
    { key: "branch", header: "Branch" },
    { key: "entered", header: "Users", align: "right", render: (b) => fmtNum(b.entered) },
    { key: "goal_met", header: "Goal met", align: "right", render: (b) => fmtNum(b.goal_met) },
    { key: "conversionRate", header: "Conversion", align: "right", sortValue: (b) => b.conversionRate ?? -1, render: (b) => fmtPct(b.conversionRate) },
  ];
  return <DataTable rows={rows} columns={cols} rowKey={(b) => `${b.flow_id}:${b.node_id}:${b.branch}`} dense />;
}

function BroadcastsTable({ rows }: { rows: StatsResponse["broadcasts"] }) {
  if (!rows.length) return <div className="p-4"><EmptyNote title="No broadcasts in this range" body="Owners can send one-off emails or pushes to a segment from Broadcasts." /></div>;
  const cols: Column<StatsResponse["broadcasts"][number]>[] = [
    { key: "name", header: "Broadcast", render: (b) => <Link href="/broadcasts" className="font-medium hover:underline">{b.name}</Link> },
    { key: "channel", header: "Channel", render: (b) => <Tag>{b.channel}</Tag> },
    { key: "status", header: "Status", render: (b) => <Tag tone={b.status === "sent" ? "success" : b.status === "sending" ? "primary" : "neutral"}>{b.status}</Tag> },
    { key: "scheduled_at", header: "When", render: (b) => fmtDate(b.scheduled_at, true) },
    ...funnelCols<StatsResponse["broadcasts"][number]>(),
  ];
  return <DataTable rows={rows} columns={cols} rowKey={(b) => b.id} dense />;
}

function MessageLog({ flows, broadcasts, csvBase }: { flows: StatsResponse["flows"]; broadcasts: StatsResponse["broadcasts"]; csvBase: string }) {
  const qc = useQueryClient();
  const [filters, setFilters] = useState({ channel: "", status: "", category: "", flow: "", broadcast: "", user: "" });
  const [userInput, setUserInput] = useState("");
  const [page, setPage] = useState(0);
  const [resend, setResend] = useState<MessageRow | null>(null);
  const [busy, setBusy] = useState(false);
  const q = useRangeQuery<LogResponse>("messages-log", "/api/ops/messages", { ...filters, page });
  const set = (k: keyof typeof filters, v: string) => {
    setFilters((f) => ({ ...f, [k]: v }));
    setPage(0);
  };
  const extra = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();

  async function doResend(reason: string) {
    if (!resend) return;
    setBusy(true);
    try {
      const r = await api<{ status: string; skipReason?: string; error?: string }>(`/api/ops/messages/${resend.id}/resend`, { method: "POST", json: { reason } });
      if (r.status === "sent") toast.success("Sent again");
      else toast.error(r.status === "skipped" ? `Skipped: ${SKIP_REASON_LABELS[r.skipReason ?? ""] ?? r.skipReason}` : (r.error ?? "Send failed"));
      await qc.invalidateQueries({ queryKey: ["ops", "messages-log"] });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
      setResend(null);
    }
  }

  const cols: Column<MessageRow>[] = [
    { key: "created_at", header: "When", render: (m) => <span className="whitespace-nowrap text-xs">{fmtDate(m.created_at, true)}</span> },
    { key: "channel", header: "Channel", render: (m) => <Tag>{m.channel}</Tag> },
    {
      key: "to",
      header: "To",
      sortValue: (m) => m.to_email ?? m.user_id ?? "",
      render: (m) => (m.user_id ? <Link href={`/users/${m.user_id}`} className="hover:underline">{m.to_email ?? "User"}</Link> : (m.to_email ?? "—")),
    },
    { key: "subject", header: "Subject / title", render: (m) => <span className="line-clamp-1 max-w-[260px]">{m.subject ?? "—"}</span> },
    { key: "source", header: "From", sortValue: (m) => m.flow_name ?? m.broadcast_name ?? m.category, render: (m) => <span className="text-xs">{m.flow_name ?? m.broadcast_name ?? m.category}</span> },
    {
      key: "status",
      header: "Status",
      render: (m) => (
        <span className="inline-flex flex-col gap-0.5">
          <Tag tone={STATUS_TONE[m.status] ?? "neutral"}>{m.status}</Tag>
          {m.skip_reason && <span className="text-[11px] text-fg-muted">{SKIP_REASON_LABELS[m.skip_reason] ?? m.skip_reason}</span>}
          {m.status === "failed" && m.error && <span className="line-clamp-1 max-w-[180px] text-[11px] text-danger" title={m.error}>{m.error}</span>}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      render: (m) =>
        m.category !== "marketing" && m.user_id && (m.channel === "email" ? m.template_id : true) ? (
          <Button size="sm" variant="ghost" onClick={() => setResend(m)} aria-label="Resend this message">
            <RotateCw className="h-3.5 w-3.5" aria-hidden /> Resend
          </Button>
        ) : null,
    },
  ];

  const total = q.data?.total ?? 0;
  const pageSize = q.data?.pageSize ?? 50;
  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <Panel className="mt-6" title="Message log" description="Every email and push, including skipped ones and why." actions={<CsvButton href={`${csvBase}${extra ? `&${extra}` : ""}`} />} bodyClassName="p-0">
      <div className="grid gap-2 border-b border-line p-3 sm:grid-cols-3 lg:grid-cols-6">
        <Select aria-label="Channel" value={filters.channel} onChange={(e) => set("channel", e.target.value)}>
          <option value="">All channels</option>
          <option value="email">Email</option>
          <option value="push">Push</option>
        </Select>
        <Select aria-label="Status" value={filters.status} onChange={(e) => set("status", e.target.value)}>
          <option value="">Any status</option>
          {["queued", "sent", "delivered", "opened", "clicked", "bounced", "complained", "failed", "skipped"].map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </Select>
        <Select aria-label="Category" value={filters.category} onChange={(e) => set("category", e.target.value)}>
          <option value="">Any type</option>
          <option value="marketing">Marketing</option>
          <option value="transactional">Transactional</option>
          <option value="test">Test</option>
          <option value="admin">Admin</option>
        </Select>
        <Select aria-label="Flow" value={filters.flow} onChange={(e) => set("flow", e.target.value)}>
          <option value="">Any flow</option>
          {flows.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </Select>
        <Select aria-label="Broadcast" value={filters.broadcast} onChange={(e) => set("broadcast", e.target.value)}>
          <option value="">Any broadcast</option>
          {broadcasts.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            set("user", userInput.trim());
          }}
        >
          <Input aria-label="User email or id" placeholder="User email or id ↵" value={userInput} onChange={(e) => setUserInput(e.target.value)} onBlur={() => userInput.trim() !== filters.user && set("user", userInput.trim())} />
        </form>
      </div>
      {q.isError ? (
        <div className="p-4">
          <ErrorNote error={q.error} onRetry={() => q.refetch()} />
        </div>
      ) : q.isLoading ? (
        <div className="space-y-2 p-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </div>
      ) : (
        <DataTable rows={q.data?.rows ?? []} columns={cols} rowKey={(m) => m.id} dense empty="No messages match these filters in this range." />
      )}
      <div className="flex items-center justify-between border-t border-line px-4 py-2 text-xs text-fg-muted">
        <span>
          {fmtNum(total)} message{total === 1 ? "" : "s"}
        </span>
        <span className="flex items-center gap-2">
          <Button size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
            Previous
          </Button>
          Page {page + 1} of {pages}
          <Button size="sm" variant="ghost" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>
            Next
          </Button>
        </span>
      </div>
      <ConfirmDialog
        open={resend !== null}
        title="Resend this message?"
        body={resend ? `“${resend.subject ?? "Message"}” goes to ${resend.to_email ?? "this user"} again. Suppressions and disabled accounts still apply.` : undefined}
        confirmLabel="Resend"
        reason
        loading={busy}
        onConfirm={doResend}
        onClose={() => setResend(null)}
      />
    </Panel>
  );
}
