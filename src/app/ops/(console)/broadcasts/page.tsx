"use client";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, RefreshCw, Send, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { useOpsQuery } from "@/components/ops/context";
import { ConfirmDialog, DataTable, EmptyNote, ErrorNote, NotConfigured, OpsPageHeader, OwnerOnly, Panel, type Column } from "@/components/ops/ui";
import { Button, Field, Input, Segmented, Select, Skeleton, Switch, Tag, Textarea } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { fmtDate, fmtNum } from "@/lib/ops/format";

interface Broadcast {
  id: string;
  name: string;
  channel: "email" | "push";
  segment_id: string | null;
  template_id: string | null;
  push: { title: string; body: string; url: string } | null;
  category: "marketing" | "transactional";
  apply_caps: boolean;
  status: "draft" | "scheduled" | "sending" | "sent" | "cancelled" | "failed";
  scheduled_at: string | null;
  sent_at: string | null;
  recipients_count: number | null;
  excluded_count: number | null;
  sent_count: number;
  created_at: string;
}

interface ListResponse {
  broadcasts: Broadcast[];
  segments: Array<{ id: string; name: string; description: string | null }>;
  templates: Array<{ id: string; name: string; category: "marketing" | "transactional"; subject: string }>;
  config: { email: boolean; push: boolean; postalAddress: boolean };
}

interface Estimate {
  recipients: number;
  segmentTotal: number;
  excluded: Record<"disabled" | "suppressed" | "unsubscribed" | "no_email" | "no_push" | "capped", number>;
  excludedTotal: number;
  problems: string[];
}

const STATUS_TONE: Record<Broadcast["status"], "neutral" | "primary" | "success" | "warning"> = {
  draft: "neutral",
  scheduled: "primary",
  sending: "primary",
  sent: "success",
  cancelled: "neutral",
  failed: "warning",
};

const EXCLUSION_LABELS: Record<keyof Estimate["excluded"], string> = {
  unsubscribed: "Unsubscribed",
  suppressed: "Suppressed (bounce/spam)",
  no_push: "Push not enabled",
  capped: "Over frequency cap",
  disabled: "Disabled accounts",
  no_email: "No email address",
};

export default function BroadcastsPage() {
  return (
    <OwnerOnly what="broadcasts">
      <Broadcasts />
    </OwnerOnly>
  );
}

function Broadcasts() {
  const qc = useQueryClient();
  const q = useOpsQuery<ListResponse>(["broadcasts"], "/api/ops/broadcasts", {
    refetchInterval: (query) => ((query.state.data as ListResponse | undefined)?.broadcasts.some((b) => b.status === "sending" || b.status === "scheduled") ? 10_000 : false),
  });
  const [editing, setEditing] = useState<Broadcast | "new" | null>(null);
  const [cancelling, setCancelling] = useState<Broadcast | null>(null);
  const [deleting, setDeleting] = useState<Broadcast | null>(null);
  const [busy, setBusy] = useState(false);
  const data = q.data;
  const segName = (id: string | null) => data?.segments.find((s) => s.id === id)?.name ?? (id ? "Deleted segment" : "—");
  const refresh = () => qc.invalidateQueries({ queryKey: ["ops", "broadcasts"] });

  async function cancel() {
    if (!cancelling) return;
    setBusy(true);
    try {
      await api(`/api/ops/broadcasts/${cancelling.id}/cancel`, { method: "POST", json: {} });
      toast.success("Broadcast cancelled");
      await refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
      setCancelling(null);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/api/ops/broadcasts/${deleting.id}`, { method: "DELETE" });
      toast.success("Draft deleted");
      await refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  }

  const cols: Column<Broadcast>[] = [
    { key: "name", header: "Broadcast", render: (b) => <span className="font-medium">{b.name}</span> },
    { key: "channel", header: "Channel", render: (b) => <Tag>{b.channel === "email" ? "Email" : "Push"}</Tag> },
    { key: "segment", header: "Segment", sortValue: (b) => segName(b.segment_id), render: (b) => segName(b.segment_id) },
    { key: "status", header: "Status", render: (b) => <Tag tone={STATUS_TONE[b.status]}>{b.status}</Tag> },
    {
      key: "progress",
      header: "Progress",
      sortValue: (b) => b.sent_count,
      render: (b) => {
        if (b.status === "draft") return <span className="text-xs text-fg-subtle">—</span>;
        const total = b.recipients_count ?? 0;
        const pct = total ? Math.min(100, Math.round((b.sent_count / total) * 100)) : 0;
        return (
          <div className="min-w-[120px]">
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Sent so far">
              <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
            </div>
            <div className="mt-1 text-xs text-fg-muted">
              {fmtNum(b.sent_count)} of {fmtNum(total)} sent
            </div>
          </div>
        );
      },
    },
    { key: "scheduled_at", header: "When", render: (b) => <span className="whitespace-nowrap text-xs">{b.sent_at ? `Sent ${fmtDate(b.sent_at, true)}` : b.scheduled_at ? fmtDate(b.scheduled_at, true) : "—"}</span> },
    {
      key: "actions",
      header: "",
      render: (b) => (
        <div className="flex justify-end gap-1">
          {(b.status === "draft" || b.status === "scheduled") && (
            <Button size="sm" variant="ghost" onClick={() => setEditing(b)}>
              {b.status === "draft" ? "Edit" : "Edit / reschedule"}
            </Button>
          )}
          {(b.status === "scheduled" || b.status === "sending") && (
            <Button size="sm" variant="ghost" onClick={() => setCancelling(b)}>
              Cancel
            </Button>
          )}
          {b.status === "draft" && (
            <Button size="sm" variant="ghost" onClick={() => setDeleting(b)} aria-label={`Delete ${b.name}`}>
              <X className="h-4 w-4" aria-hidden />
            </Button>
          )}
          {(b.status === "sent" || b.status === "sending") && (
            <Link href="/messages" className="inline-flex h-9 items-center rounded-xl px-3 text-sm font-semibold hover:bg-muted">
              Results
            </Link>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <OpsPageHeader
        title="Broadcasts"
        description="One-off emails or pushes to a saved segment. Sent in batches by the automations job every 5 minutes (or right away with Send now)."
        actions={
          <Button size="sm" onClick={() => setEditing("new")} disabled={!data}>
            <Plus className="h-4 w-4" aria-hidden /> New broadcast
          </Button>
        }
      />
      {data && !data.config.email && <NotConfigured what="sending email" env={["RESEND_API_KEY", "EMAIL_FROM"]} />}
      {data && !data.config.postalAddress && <NotConfigured what="marketing footer address" env="COMPANY_POSTAL_ADDRESS">Marketing email broadcasts can&apos;t be sent without it.</NotConfigured>}
      {data && !data.config.push && <NotConfigured what="web push" env={["NEXT_PUBLIC_VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"]} />}
      {q.isError && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}

      {editing && data && (
        <Composer
          key={editing === "new" ? "new" : editing.id}
          initial={editing === "new" ? null : editing}
          options={data}
          onClose={() => setEditing(null)}
          onChanged={refresh}
        />
      )}

      <Panel title="All broadcasts" bodyClassName="p-0">
        {q.isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : data && data.broadcasts.length ? (
          <DataTable rows={data.broadcasts} columns={cols} rowKey={(b) => b.id} />
        ) : (
          <div className="p-4">
            <EmptyNote title="No broadcasts yet" body="Pick a segment and a template (or write a push) to send a one-off message. You'll see the exact recipient count before anything goes out." />
          </div>
        )}
      </Panel>

      <ConfirmDialog
        open={cancelling !== null}
        title="Cancel this broadcast?"
        body={cancelling ? `Nobody else will get “${cancelling.name}”. ${cancelling.sent_count ? `${fmtNum(cancelling.sent_count)} already sent stay sent.` : ""}` : undefined}
        confirmLabel="Cancel broadcast"
        danger
        loading={busy}
        onConfirm={cancel}
        onClose={() => setCancelling(null)}
      />
      <ConfirmDialog
        open={deleting !== null}
        title="Delete this draft?"
        body={deleting ? `“${deleting.name}” will be removed.` : undefined}
        confirmLabel="Delete"
        danger
        loading={busy}
        onConfirm={remove}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}

interface FormState {
  name: string;
  channel: "email" | "push";
  segment_id: string;
  template_id: string;
  push: { title: string; body: string; url: string };
  category: "marketing" | "transactional";
  apply_caps: boolean;
}

function toForm(b: Broadcast | null): FormState {
  return {
    name: b?.name ?? "",
    channel: b?.channel ?? "email",
    segment_id: b?.segment_id ?? "",
    template_id: b?.template_id ?? "",
    push: b?.push ?? { title: "", body: "", url: "/" },
    category: b?.category ?? "marketing",
    apply_caps: b?.apply_caps ?? true,
  };
}

/** datetime-local value for "now + 1 hour" in the viewer's timezone. */
function defaultLocalTime(): string {
  const d = new Date(Date.now() + 3600_000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function Composer({ initial, options, onClose, onChanged }: { initial: Broadcast | null; options: ListResponse; onClose: () => void; onChanged: () => void }) {
  const [form, setForm] = useState<FormState>(() => toForm(initial));
  const [savedForm, setSavedForm] = useState<string>(() => JSON.stringify(toForm(initial)));
  const [id, setId] = useState<string | null>(initial?.id ?? null);
  const dirty = JSON.stringify(form) !== savedForm;
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [when, setWhen] = useState<"now" | "later">("now");
  const [at, setAt] = useState(defaultLocalTime);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const est = useOpsQuery<Estimate>(["broadcast-estimate", id, savedForm], id && !dirty ? `/api/ops/broadcasts/${id}/estimate` : null, { staleTime: 0 });
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function save(): Promise<string | null> {
    setSaving(true);
    try {
      const body = {
        name: form.name.trim() || "Untitled broadcast",
        channel: form.channel,
        segment_id: form.segment_id || null,
        template_id: form.channel === "email" ? form.template_id || null : null,
        push: form.channel === "push" ? form.push : null,
        category: form.category,
        apply_caps: form.apply_caps,
      };
      const res = id
        ? await api<{ broadcast: Broadcast }>(`/api/ops/broadcasts/${id}`, { method: "PATCH", json: body })
        : await api<{ broadcast: Broadcast }>("/api/ops/broadcasts", { method: "POST", json: body });
      setId(res.broadcast.id);
      const f = { ...form, name: body.name };
      setForm(f);
      setSavedForm(JSON.stringify(f));
      onChanged();
      toast.success(initial?.status === "scheduled" ? "Saved as draft — schedule it again to send" : "Draft saved");
      return res.broadcast.id;
    } catch (e) {
      toast.error(errorMessage(e));
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function test() {
    const bid = dirty || !id ? await save() : id;
    if (!bid) return;
    setTesting(true);
    try {
      const r = await api<{ to: string }>(`/api/ops/broadcasts/${bid}/test`, { method: "POST", json: {} });
      toast.success(`Test sent to ${r.to}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setTesting(false);
    }
  }

  async function send() {
    if (!id || !est.data) return;
    setSending(true);
    try {
      const atIso = when === "later" ? new Date(at).toISOString() : null;
      await api(`/api/ops/broadcasts/${id}/schedule`, { method: "POST", json: { at: atIso, confirm: String(est.data.recipients) } });
      toast.success(when === "now" ? "Sending now" : `Scheduled for ${fmtDate(atIso, true)}`);
      onChanged();
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
      await est.refetch();
    } finally {
      setSending(false);
      setConfirmOpen(false);
    }
  }

  const templates = options.templates;
  const selectedTemplate = templates.find((t) => t.id === form.template_id);
  const e = est.data;
  const canSend = Boolean(id && !dirty && e && !e.problems.length && e.recipients > 0 && (when === "now" || at));
  const openConfirm = () => {
    if (when === "later" && !(new Date(at).getTime() > Date.now())) {
      toast.error("Pick a time in the future.");
      return;
    }
    setConfirmOpen(true);
  };

  return (
    <Panel
      className="mb-6"
      title={initial ? `Edit “${initial.name}”` : "New broadcast"}
      description={initial?.status === "scheduled" ? `Scheduled for ${fmtDate(initial.scheduled_at, true)}. Saving changes moves it back to draft.` : undefined}
      actions={
        <Button size="sm" variant="ghost" onClick={onClose} aria-label="Close composer">
          <X className="h-4 w-4" aria-hidden />
        </Button>
      }
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name (internal)" htmlFor="bc-name">
              <Input id="bc-name" value={form.name} maxLength={120} onChange={(ev) => set("name", ev.target.value)} placeholder="e.g. December feature update" />
            </Field>
            <Field label="Channel">
              <Segmented
                value={form.channel}
                onChange={(v) => set("channel", v)}
                options={[
                  { value: "email", label: "Email" },
                  { value: "push", label: "Push" },
                ]}
              />
            </Field>
            <Field label="Segment" htmlFor="bc-segment" hint={options.segments.length ? undefined : <>No segments yet. <Link href="/segments" className="underline">Create one</Link>.</>}>
              <Select id="bc-segment" value={form.segment_id} onChange={(ev) => set("segment_id", ev.target.value)}>
                <option value="">Choose a segment…</option>
                {options.segments.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Type" htmlFor="bc-category" hint={form.category === "transactional" ? "Only for account notices. Ignores unsubscribes and caps." : "Respects unsubscribes."}>
              <Select id="bc-category" value={form.category} onChange={(ev) => set("category", ev.target.value as FormState["category"])}>
                <option value="marketing">Marketing</option>
                <option value="transactional">Transactional</option>
              </Select>
            </Field>
          </div>

          {form.channel === "email" ? (
            <Field label="Email template" htmlFor="bc-template" hint={selectedTemplate ? `Subject: ${selectedTemplate.subject}` : <Link href="/templates" className="underline">Manage templates</Link>}>
              <Select id="bc-template" value={form.template_id} onChange={(ev) => set("template_id", ev.target.value)}>
                <option value="">Choose a template…</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.category})
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <div className="grid gap-3">
              <Field label="Push title" htmlFor="bc-push-title">
                <Input id="bc-push-title" value={form.push.title} maxLength={80} onChange={(ev) => set("push", { ...form.push, title: ev.target.value })} />
              </Field>
              <Field label="Message" htmlFor="bc-push-body">
                <Textarea id="bc-push-body" rows={2} value={form.push.body} maxLength={240} onChange={(ev) => set("push", { ...form.push, body: ev.target.value })} />
              </Field>
              <Field label="Opens" htmlFor="bc-push-url" hint="A path in the app, like / or /progress.">
                <Input id="bc-push-url" value={form.push.url} maxLength={500} onChange={(ev) => set("push", { ...form.push, url: ev.target.value })} />
              </Field>
            </div>
          )}

          {form.category === "marketing" && (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-line bg-bg p-3">
              <div className="text-sm">
                <div className="font-medium">Apply frequency caps and quiet hours</div>
                <p className="mt-0.5 text-xs text-fg-muted">
                  Members over their weekly marketing limit, or in quiet hours in their own timezone when their batch goes out, are <strong>skipped</strong> (not delayed) and logged with the reason.
                </p>
              </div>
              <Switch checked={form.apply_caps} onChange={(v) => set("apply_caps", v)} label="Apply frequency caps and quiet hours" />
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <Button size="sm" variant="outline" onClick={save} loading={saving} disabled={!dirty && Boolean(id)}>
              {id ? "Save changes" : "Save draft"}
            </Button>
            <Button size="sm" variant="outline" onClick={test} loading={testing}>
              <Send className="h-4 w-4" aria-hidden /> Send test to me
            </Button>
          </div>
        </div>

        <div className="space-y-3">
          <div className="rounded-xl border border-line p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Recipients</h3>
              {id && !dirty && (
                <button type="button" className="rounded-lg p-1 text-fg-muted hover:bg-muted" onClick={() => est.refetch()} aria-label="Refresh estimate">
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {!id || dirty ? (
              <p className="mt-2 text-sm text-fg-muted">Save the draft to see who will get it.</p>
            ) : est.isLoading ? (
              <Skeleton className="mt-3 h-24 w-full" />
            ) : est.isError ? (
              <div className="mt-2">
                <ErrorNote error={est.error} onRetry={() => est.refetch()} />
              </div>
            ) : e ? (
              <>
                <div className="mt-2 text-3xl font-semibold tabular-nums">{fmtNum(e.recipients)}</div>
                <div className="text-xs text-fg-muted">
                  of {fmtNum(e.segmentTotal)} in the segment · {fmtNum(e.excludedTotal)} excluded
                </div>
                {e.excludedTotal > 0 && (
                  <ul className="mt-3 space-y-1 text-sm">
                    {(Object.keys(EXCLUSION_LABELS) as Array<keyof Estimate["excluded"]>)
                      .filter((k) => e.excluded[k] > 0)
                      .map((k) => (
                        <li key={k} className="flex justify-between">
                          <span className="text-fg-muted">{EXCLUSION_LABELS[k]}</span>
                          <span className="tabular-nums">{fmtNum(e.excluded[k])}</span>
                        </li>
                      ))}
                  </ul>
                )}
                {e.problems.length > 0 && (
                  <ul className="mt-3 space-y-1 rounded-lg bg-warning/10 p-2 text-xs text-fg" role="alert">
                    {e.problems.map((p) => (
                      <li key={p}>• {p}</li>
                    ))}
                  </ul>
                )}
              </>
            ) : null}
          </div>

          <div className="rounded-xl border border-line p-4">
            <h3 className="text-sm font-semibold">Send</h3>
            <Segmented
              className="mt-2"
              value={when}
              onChange={setWhen}
              options={[
                { value: "now", label: "Send now" },
                { value: "later", label: "Schedule" },
              ]}
            />
            {when === "later" && (
              <label className="mt-3 block text-sm">
                <span className="text-fg-muted">Start sending at (your local time)</span>
                <Input type="datetime-local" className="mt-1" value={at} onChange={(ev) => setAt(ev.target.value)} />
              </label>
            )}
            <Button className="mt-3 w-full" onClick={openConfirm} disabled={!canSend}>
              {when === "now" ? "Send now…" : "Schedule…"}
            </Button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title={when === "now" ? "Send this broadcast now?" : "Schedule this broadcast?"}
        body={
          e ? (
            <>
              {form.channel === "email" ? "Email" : "Push"} to <strong>{fmtNum(e.recipients)}</strong> people in “{options.segments.find((s) => s.id === form.segment_id)?.name}”
              {when === "later" ? `, starting ${fmtDate(new Date(at).toISOString(), true)}` : ""}. This can&apos;t be undone once messages go out.
            </>
          ) : undefined
        }
        typed={e ? String(e.recipients) : undefined}
        confirmLabel={when === "now" ? "Send" : "Schedule"}
        loading={sending}
        onConfirm={send}
        onClose={() => setConfirmOpen(false)}
      />
    </Panel>
  );
}
