"use client";
import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ConfirmDialog, DataTable, EmptyNote, ErrorNote, OpsPageHeader, OwnerOnly, Panel, type Column } from "@/components/ops/ui";
import { useOps, useOpsQuery } from "@/components/ops/context";
import { Button, Field, Input, Skeleton } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { fmtDate, fmtUsd } from "@/lib/ops/format";

interface SpendRow {
  id: string;
  spend_date: string;
  channel: string;
  amount_usd: number;
  notes: string | null;
  created_at: string;
}
interface SpendData {
  rows: SpendRow[];
  totals: Array<{ channel: string; amountUsd: number }>;
}

const SUGGESTED = ["tiktok", "instagram", "facebook", "google", "youtube", "reddit", "apple_search_ads", "influencer", "newsletter"];

function today(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export default function SpendPage() {
  return (
    <div>
      <OpsPageHeader
        title="Marketing spend"
        description="Enter what you spend per channel so Attribution can work out CAC and payback. Use the same channel name as the utm_source on your links (e.g. tiktok)."
      />
      <OwnerOnly what="marketing spend">
        <SpendManager />
      </OwnerOnly>
    </div>
  );
}

function SpendManager() {
  const { isOwner } = useOps();
  const qc = useQueryClient();
  const q = useOpsQuery<SpendData>(["spend"], "/api/ops/spend", { enabled: isOwner });
  const [date, setDate] = useState(today);
  const [channel, setChannel] = useState("");
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<SpendRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["ops", "spend"] });
    void qc.invalidateQueries({ queryKey: ["ops", "attribution"] });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = Number(amount);
    if (!channel.trim()) return toast.error("Enter a channel.");
    if (!Number.isFinite(value) || value < 0) return toast.error("Enter an amount in US dollars.");
    setSaving(true);
    try {
      await api("/api/ops/spend", { method: "POST", json: { spend_date: date, channel: channel.trim(), amount_usd: value, notes: notes.trim() || null } });
      toast.success(`Added ${fmtUsd(value)} for ${channel.trim().toLowerCase()}`);
      setAmount("");
      setNotes("");
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await api(`/api/ops/spend/${deleting.id}`, { method: "DELETE" });
      toast.success("Spend row deleted");
      setDeleting(null);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleteBusy(false);
    }
  };

  const channels = [...new Set([...(q.data?.totals.map((t) => t.channel) ?? []), ...SUGGESTED])];
  const columns: Column<SpendRow>[] = [
    { key: "spend_date", header: "Date", render: (r) => fmtDate(`${r.spend_date}T12:00:00Z`) },
    { key: "channel", header: "Channel", render: (r) => <span className="font-medium">{r.channel}</span> },
    { key: "amount_usd", header: "Amount", align: "right", render: (r) => fmtUsd(r.amount_usd, { cents: true }) },
    { key: "notes", header: "Notes", render: (r) => <span className="text-fg-muted">{r.notes ?? ""}</span> },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (r) => (
        <button type="button" onClick={() => setDeleting(r)} className="rounded-lg p-1.5 text-fg-muted hover:bg-muted hover:text-danger" aria-label={`Delete ${r.channel} spend on ${r.spend_date}`}>
          <Trash2 className="h-4 w-4" />
        </button>
      ),
    },
  ];

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Panel title="Add spend" className="self-start">
        <form onSubmit={submit} className="space-y-3">
          <Field label="Date" htmlFor="spend-date">
            <Input id="spend-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required max={today()} />
          </Field>
          <Field label="Channel" htmlFor="spend-channel" hint="Lower-case, matching utm_source.">
            <Input id="spend-channel" list="spend-channels" value={channel} onChange={(e) => setChannel(e.target.value)} maxLength={100} required autoComplete="off" />
            <datalist id="spend-channels">
              {channels.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label="Amount (USD)" htmlFor="spend-amount">
            <Input id="spend-amount" type="number" inputMode="decimal" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
          </Field>
          <Field label="Notes (optional)" htmlFor="spend-notes">
            <Input id="spend-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
          </Field>
          <Button type="submit" loading={saving} className="w-full">
            Add spend
          </Button>
        </form>
      </Panel>

      <div className="space-y-4 lg:col-span-2">
        {q.isError && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}
        <Panel title="Totals by channel" description="All time.">
          {q.isLoading ? (
            <Skeleton className="h-12 w-full" />
          ) : !q.data?.totals.length ? (
            <p className="text-sm text-fg-muted">Nothing entered yet.</p>
          ) : (
            <ul className="flex flex-wrap gap-2 text-sm">
              {q.data.totals.map((t) => (
                <li key={t.channel} className="rounded-xl border border-line px-3 py-1.5">
                  <span className="font-medium">{t.channel}</span> <span className="tabular-nums text-fg-muted">{fmtUsd(t.amountUsd)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Entries" bodyClassName="p-0">
          {q.isLoading ? (
            <div className="p-4">
              <Skeleton className="h-40 w-full" />
            </div>
          ) : !q.data?.rows.length ? (
            <div className="p-4">
              <EmptyNote title="No spend entered" body="Add what you spent on ads, sponsorships or influencers. Attribution shows CAC once spend and paid users exist for the same channel." />
            </div>
          ) : (
            <DataTable rows={q.data.rows} columns={columns} rowKey={(r) => r.id} dense />
          )}
        </Panel>
      </div>

      <ConfirmDialog
        open={deleting !== null}
        title="Delete this spend row?"
        body={deleting ? `${fmtUsd(deleting.amount_usd, { cents: true })} on ${deleting.channel} for ${deleting.spend_date}. This is recorded in the audit log.` : undefined}
        confirmLabel="Delete"
        danger
        loading={deleteBusy}
        onConfirm={remove}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
