"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CloudOff, Loader2, Plus, RotateCcw, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { cn } from "@/components/ui/primitives";
import { api, errorMessage, haptic, newRequestId } from "@/lib/client/api";
import { useRefreshNutrition } from "@/lib/client/hooks";
import { postOrQueue, useOutbox } from "@/lib/client/outbox";
import type { Suggestion } from "@/lib/nutrition/suggestions";

const dismissKey = (today: string) => `fuel-quickadd-dismissed-${today}`;
function readDismissed(today: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(dismissKey(today)) ?? "[]");
  } catch {
    return [];
  }
}

/**
 * One-tap repeats for the meal that fits the time of day ("Your usual
 * breakfast", "Same as Tuesday's lunch"). One slim row; hidden when there's
 * nothing useful to suggest.
 */
export function QuickAdd({ today, entryCount }: { today: string; entryCount: number }) {
  const qc = useQueryClient();
  const refresh = useRefreshNutrition();
  const [busy, setBusy] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string[]>(() => readDismissed(today));
  const q = useQuery({
    queryKey: ["suggestions", today, entryCount],
    queryFn: () => api<{ suggestions: Suggestion[] }>("/api/suggestions"),
    staleTime: 5 * 60_000,
  });
  const items = (q.data?.suggestions ?? []).filter((s) => !dismissed.includes(s.key));
  if (!items.length) return null;

  const log = async (s: Suggestion) => {
    setBusy(s.key);
    haptic();
    const created: string[] = [];
    let queued = false;
    try {
      for (const id of s.entryIds) {
        const r = await postOrQueue<{ entry: { id: string } }>(`/api/entries/${id}/duplicate`, { client_request_id: newRequestId(), local_date: today, meal_type: s.mealType }, { label: s.entryIds.length > 1 ? `${s.label} (part)` : s.detail, idempotent: true });
        if (r.queued) queued = true;
        else created.push(r.data.entry.id);
      }
      haptic("success");
      if (queued) {
        dismiss(s.key);
        toast.success(`${s.label} saved offline — it'll sync when you're back online`);
        setBusy(null);
        return;
      }
      refresh();
      qc.invalidateQueries({ queryKey: ["suggestions"] });
      toast.success(`Logged ${s.detail.length > 40 ? s.label.toLowerCase() : s.detail}`, {
        action: {
          label: "Undo",
          onClick: async () => {
            await Promise.all(created.map((cid) => api(`/api/entries/${cid}`, { method: "DELETE" }).catch(() => undefined)));
            refresh();
            qc.invalidateQueries({ queryKey: ["suggestions"] });
          },
        },
      });
    } catch (e) {
      toast.error(errorMessage(e));
      if (created.length) refresh();
    }
    setBusy(null);
  };
  const dismiss = (key: string) => {
    const next = [...dismissed, key];
    setDismissed(next);
    try {
      localStorage.setItem(dismissKey(today), JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="-mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-testid="quick-add" aria-label="Quick add">
      {items.map((s) => (
        <div key={s.key} className={cn("flex shrink-0 snap-start items-center gap-2.5 rounded-2xl border border-line bg-card py-2 pl-3 pr-2", items.length > 1 ? "w-[78%]" : "w-full")}>
          <RotateCcw className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-semibold">{s.label}</div>
            <div className="truncate text-xs text-fg-muted">
              {s.detail}
              {s.calories !== null ? ` · ${s.calories.toLocaleString()} cal` : ""}
            </div>
          </div>
          <button type="button" onClick={() => dismiss(s.key)} className="rounded-full p-1 text-fg-subtle" aria-label={`Hide ${s.label}`}>
            <X className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => log(s)}
            disabled={busy !== null}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-white transition active:scale-90 disabled:opacity-60"
            aria-label={`Log ${s.label}: ${s.detail}`}
          >
            {busy === s.key ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" strokeWidth={2.5} />}
          </button>
        </div>
      ))}
    </div>
  );
}

/** Things logged without a connection, shown until they sync. */
export function PendingSync() {
  const items = useOutbox();
  if (!items.length) return null;
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-dashed border-line bg-card px-3.5 py-3" data-testid="pending-sync">
      <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" />
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-semibold">
          {items.length} item{items.length === 1 ? "" : "s"} waiting to sync
        </div>
        <div className="truncate text-xs text-fg-muted">{items.map((i) => i.label).join(" · ")}</div>
      </div>
    </div>
  );
}

