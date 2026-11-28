"use client";
import { Droplets, Minus, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, Input } from "@/components/ui/primitives";
import { ProgressBar } from "@/components/ui/rings";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage, haptic } from "@/lib/client/api";
import { useMe, useRefreshNutrition } from "@/lib/client/hooks";
import { formatTime } from "@/lib/dates";
import { flOzToMl, formatWater, mlToFlOz } from "@/lib/nutrition/units";

export function useAddWater() {
  const refresh = useRefreshNutrition();
  return async (amount_ml: number, local_date: string) => {
    try {
      await api("/api/water", { method: "POST", json: { amount_ml, local_date } });
      haptic("success");
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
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
            onClick={async () => {
              await add(p.ml, date);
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
          await add(ml, date);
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
  const refresh = useRefreshNutrition();
  const [open, setOpen] = useState(false);
  const total = water.reduce((s, w) => s + w.amount_ml, 0);
  const step = units === "imperial" ? flOzToMl(8) : 250;

  const removeLast = async () => {
    const last = water[water.length - 1];
    if (!last) return;
    try {
      await api(`/api/water/${last.id}`, { method: "DELETE" });
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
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
          <div className="mt-4 divide-y divide-line rounded-2xl border border-line">
            {water.map((w) => (
              <WaterRow key={w.id} w={w} units={units} tz={tz} />
            ))}
          </div>
        )}
      </Sheet>
    </Card>
  );
}

function WaterRow({ w, units, tz }: { w: { id: string; amount_ml: number; logged_at: string }; units: "imperial" | "metric"; tz: string }) {
  const refresh = useRefreshNutrition();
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
    <div className="flex items-center gap-3 px-4 py-2.5">
      <span className="text-sm text-fg-muted tabular">{formatTime(w.logged_at, tz)}</span>
      {editing ? (
        <form className="flex flex-1 gap-2" onSubmit={(e) => (e.preventDefault(), save())}>
          <Input className="h-9" inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} autoFocus aria-label="Amount" />
          <Button size="sm" type="submit">
            Save
          </Button>
        </form>
      ) : (
        <button className="flex-1 text-left font-semibold tabular" onClick={() => setEditing(true)}>
          {formatWater(w.amount_ml, units)}
        </button>
      )}
      <button
        aria-label="Delete water entry"
        className="rounded-full p-2 text-fg-subtle hover:bg-muted"
        onClick={async () => {
          try {
            await api(`/api/water/${w.id}`, { method: "DELETE" });
            refresh();
          } catch (e) {
            toast.error(errorMessage(e));
          }
        }}
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );
}
