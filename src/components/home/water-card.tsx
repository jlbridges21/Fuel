"use client";
import { Droplets, Minus, Plus, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, Input } from "@/components/ui/primitives";
import { ProgressBar } from "@/components/ui/rings";
import { Sheet } from "@/components/ui/sheet";
import { SwipeRow } from "@/components/ui/swipe-row";
import { api, errorMessage, haptic, newRequestId } from "@/lib/client/api";
import { postOrQueue, putBack, takeBack, type OutboxItem } from "@/lib/client/outbox";
import { deleteWithUndo, restoreItem } from "@/lib/client/undo";
import { useMe, useRefreshNutrition, type DayResponse } from "@/lib/client/hooks";
import { formatTime } from "@/lib/dates";
import { flOzToMl, formatWater, mlToFlOz } from "@/lib/nutrition/units";

type WaterEntry = { id: string; amount_ml: number; logged_at: string };

/** Saves still in flight: temp id → promise of the real id (so "−" on a just-added glass works). */
const pendingWater = new Map<string, Promise<string | null>>();

/**
 * Optimistic water logging: the Home card updates the instant you tap, the
 * request runs in the background, and a failure rolls the change back.
 */
function useWaterCache() {
  const qc = useQueryClient();
  const edit = (date: string, fn: (w: WaterEntry[]) => WaterEntry[]) => {
    void qc.cancelQueries({ queryKey: ["day", date] });
    qc.setQueryData<DayResponse>(["day", date], (d) => (d ? { ...d, water: fn(d.water) } : d));
  };
  // Water feeds the Health Score; the day itself is already correct in the cache.
  const settle = () => qc.invalidateQueries({ queryKey: ["health-score"] });
  return { edit, settle };
}

export function useAddWater() {
  const { edit, settle } = useWaterCache();
  return async (amount_ml: number, local_date: string) => {
    const requestId = newRequestId();
    const tempId = `temp-${requestId}`;
    haptic("success");
    edit(local_date, (w) => [...w, { id: tempId, amount_ml, logged_at: new Date().toISOString() }]);
    const saving = postOrQueue<{ water: WaterEntry }>("/api/water", { client_request_id: requestId, amount_ml, local_date }, { label: `Water · ${amount_ml} ml` }).then(
      (r) => {
        // Offline: keep the optimistic glass; it syncs (and is replaced) when the connection returns.
        if (r.queued) return null;
        edit(local_date, (w) => w.map((x) => (x.id === tempId ? { ...r.data.water, amount_ml: Number(r.data.water.amount_ml) } : x)));
        settle();
        return r.data.water.id;
      },
      (e) => {
        edit(local_date, (w) => w.filter((x) => x.id !== tempId));
        toast.error(errorMessage(e));
        return null;
      },
    );
    pendingWater.set(tempId, saving);
    void saving.finally(() => pendingWater.delete(tempId));
  };
}

export function useRemoveWater() {
  const { edit, settle } = useWaterCache();
  const qc = useQueryClient();
  return async (entry: WaterEntry, local_date: string) => {
    // If it's still being saved, wait for the real id before deleting.
    let id = entry.id;
    const real = async () => {
      if (id.startsWith("temp-")) id = (await (pendingWater.get(id) ?? Promise.resolve(null))) ?? id;
      edit(local_date, (w) => w.filter((x) => x.id !== id || undone)); // the save may have swapped the temp row back in
      return id;
    };
    let undone = false;
    let waiting: OutboxItem | null = null;
    await deleteWithUndo({
      label: "Water deleted",
      hide: () => {
        edit(local_date, (w) => w.filter((x) => x.id !== entry.id));
        return () => {
          undone = true;
          edit(local_date, (w) => (w.some((x) => x.id === id) ? w : [...w, { ...entry, id }].sort((a, b) => a.logged_at.localeCompare(b.logged_at))));
        };
      },
      remove: async () => {
        const saved = await real();
        if (!saved.startsWith("temp-")) await api(`/api/water/${saved}`, { method: "DELETE" });
        else waiting = await takeBack(saved.slice("temp-".length)); // logged offline and not sent yet
      },
      restore: () => (id.startsWith("temp-") ? (waiting ? putBack(waiting) : Promise.resolve()) : restoreItem("water", id)),
      settled: () => {
        settle();
        void qc.invalidateQueries({ queryKey: ["day", local_date] });
      },
    });
  };
}

export function WaterQuickAdd({ date, onDone }: { date: string; onDone?: () => void }) {
  const me = useMe();
  const units = me.data?.profile.units ?? "imperial";
  const add = useAddWater();
  const [custom, setCustom] = useState("");
  const presets = units === "imperial" ? [8, 16, 24].map((oz) => ({ label: `${oz} fl oz`, ml: flOzToMl(oz) })) : [250, 500, 750].map((ml) => ({ label: `${ml} ml`, ml }));
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        {presets.map((p) => (
          <Button
            key={p.label}
            variant="secondary"
            size="lg"
              onClick={() => {
              void add(p.ml, date);
              onDone?.();
            }}
          >
            {p.label}
          </Button>
        ))}
      </div>
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const n = Number(custom);
          if (!(n > 0)) return;
          const ml = units === "imperial" ? flOzToMl(n) : n;
          if (ml > 5000) return toast.error("That's more than 5 liters at once.");
          void add(ml, date);
          setCustom("");
          onDone?.();
        }}
      >
        <Input inputMode="decimal" placeholder={`Custom (${units === "imperial" ? "fl oz" : "ml"})`} value={custom} onChange={(e) => setCustom(e.target.value.replace(/[^\d.]/g, ""))} aria-label="Custom water amount" />
        <Button type="submit" disabled={!custom}>
          Add
        </Button>
      </form>
    </div>
  );
}

export function WaterCard({ date, water, targetMl }: { date: string; water: Array<{ id: string; amount_ml: number; logged_at: string }>; targetMl: number | null }) {
  const me = useMe();
  const units = me.data?.profile.units ?? "imperial";
  const tz = me.data?.profile.timezone ?? "UTC";
  const add = useAddWater();
  const remove = useRemoveWater();
  const [open, setOpen] = useState(false);
  const total = water.reduce((s, w) => s + w.amount_ml, 0);
  const step = units === "imperial" ? flOzToMl(8) : 250;

  const removeLast = () => {
    const last = water[water.length - 1];
    if (last) void remove(last, date);
  };

  return (
    <Card className="p-4">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-water/12 text-water">
          <Droplets className="h-5 w-5" />
        </span>
        <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(true)} aria-label="Water details">
          <div className="text-[15px] font-semibold">Water</div>
          <div className="text-[13px] text-fg-muted tabular">
            {formatWater(total, units)}
            {targetMl ? ` of ${formatWater(targetMl, units)}` : ""}
          </div>
        </button>
        <Button variant="secondary" size="icon" onClick={removeLast} disabled={!water.length} aria-label="Remove last water entry">
          <Minus className="h-5 w-5" />
        </Button>
        <Button size="icon" onClick={() => add(step, date)} aria-label={`Add ${units === "imperial" ? "8 fl oz" : "250 ml"} water`} className="bg-water hover:bg-water/90">
          <Plus className="h-5 w-5" />
        </Button>
      </div>
      {targetMl ? <ProgressBar className="mt-3" value={total / targetMl} color="var(--water)" height={6} /> : null}

      <Sheet open={open} onOpenChange={setOpen} title="Water" description={`${formatWater(total, units)} today`}>
        <WaterQuickAdd date={date} />
        {water.length > 0 && (
          <div className="mt-4 divide-y divide-line overflow-hidden rounded-2xl border border-line">
            {water.map((w) => (
              <WaterRow key={w.id} w={w} units={units} tz={tz} date={date} />
            ))}
          </div>
        )}
      </Sheet>
    </Card>
  );
}

function WaterRow({ w, units, tz, date }: { w: WaterEntry; units: "imperial" | "metric"; tz: string; date: string }) {
  const refresh = useRefreshNutrition();
  const remove = useRemoveWater();
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(String(Math.round(units === "imperial" ? mlToFlOz(w.amount_ml) : w.amount_ml)));
  const save = async () => {
    const n = Number(val);
    if (!(n > 0)) return;
    try {
      await api(`/api/water/${w.id}`, { method: "PATCH", json: { amount_ml: units === "imperial" ? flOzToMl(n) : n } });
      setEditing(false);
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <SwipeRow className="rounded-none" actionLabel="Delete" onAction={() => void remove(w, date)} disabled={editing}>
    <div className="flex items-center gap-3 px-4 py-1.5">
      <span className="text-sm text-fg-muted tabular">{formatTime(w.logged_at, tz)}</span>
      {editing ? (
        <form className="flex flex-1 gap-2" onSubmit={(e) => (e.preventDefault(), save())}>
          <Input className="h-9" inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} autoFocus aria-label="Amount" />
          <Button size="sm" type="submit">
            Save
          </Button>
        </form>
      ) : (
        <button className="min-h-11 flex-1 text-left font-semibold tabular" onClick={() => setEditing(true)}>
          {formatWater(w.amount_ml, units)}
        </button>
      )}
      <button
        aria-label="Delete water entry"
        className="flex h-11 w-11 items-center justify-center rounded-full text-fg-subtle hover:bg-muted"
        onClick={() => void remove(w, date)}
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
    </SwipeRow>
  );
}
