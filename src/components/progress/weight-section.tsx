"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Scale, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { ProgressResponse } from "@/app/(app)/progress/page";
import { Button, Card, Field, Input, Skeleton } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage, haptic } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { prettyDate, todayIn } from "@/lib/dates";
import { displayWeightValue, lbToKg, weightUnitLabel, type UnitSystem } from "@/lib/nutrition/units";

const WeightChart = dynamic(() => import("./charts").then((m) => m.WeightChart), { ssr: false, loading: () => <Skeleton className="h-[220px]" /> });

interface WeightRow {
  id: string;
  weight_kg: number;
  local_date: string;
  measured_at: string;
  note: string | null;
}

export function WeightSection({ progress, units, autoOpen }: { progress?: ProgressResponse; units: UnitSystem; autoOpen?: boolean }) {
  const qc = useQueryClient();
  const me = useMe();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<WeightRow | null>(null);
  const list = useQuery({ queryKey: ["weights"], queryFn: () => api<{ weights: WeightRow[] }>("/api/weight") });
  useEffect(() => {
    if (autoOpen) setOpen(true);
  }, [autoOpen]);

  const u = weightUnitLabel(units);
  const conv = (kg: number) => displayWeightValue(kg, units);
  const w = progress?.weights ?? [];
  const current = w.length ? w[w.length - 1].trend : null;
  const start = progress?.startWeight ?? null;
  const target = progress?.targetWeight ?? null;
  const change = current !== null && start !== null ? current - start : null;
  const proj = progress?.projection;
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["weights"] });
    qc.invalidateQueries({ queryKey: ["progress"] });
  };

  let projText: string | null = null;
  if (proj) {
    if (proj.status === "ok") projText = `At your current trend (${conv(Math.abs(proj.ratePerWeek)).toFixed(1)} ${u}/week) you may reach your goal between ${prettyDate(proj.earliest)} and ${prettyDate(proj.latest)}.`;
    else if (proj.status === "reached") projText = "You're at your goal weight. 🎉";
    else if (proj.status === "insufficient") projText = "Log your weight a few times a week for 2+ weeks to see a projection.";
    else if (proj.status === "wrong_direction") projText = "Your recent trend is moving away from your goal, so there's no projection right now.";
    else if (proj.status === "flat") projText = "Your weight has been steady recently, so there's no meaningful projection yet.";
    else if (proj.status === "no_target") projText = "Set a target weight in Profile → Goals to see a projection.";
  }

  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-bold">
          <Scale className="h-5 w-5 text-primary" /> Weight
        </h2>
        <Button size="sm" onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" /> Log weight
        </Button>
      </div>
      <div className="grid grid-cols-4 gap-2 text-center">
        {[
          { l: "Start", v: start },
          { l: "Current", v: current },
          { l: "Goal", v: target },
          { l: "Change", v: change, signed: true },
        ].map((s) => (
          <div key={s.l} className="rounded-2xl bg-muted py-2">
            <div className="text-[15px] font-bold tabular">{s.v === null ? "—" : `${s.signed && s.v > 0 ? "+" : ""}${conv(s.v).toFixed(1)}`}</div>
            <div className="text-[11px] text-fg-muted">
              {s.l}
              {s.v !== null ? ` (${u})` : ""}
            </div>
          </div>
        ))}
      </div>
      {w.length >= 2 ? (
        <WeightChart data={w.map((p) => ({ date: p.date, weight: conv(p.weight_kg), trend: conv(p.trend) }))} target={target !== null ? conv(target) : null} unit={u} />
      ) : (
        <p className="py-6 text-center text-sm text-fg-muted">Log at least two weigh-ins to see your trend.</p>
      )}
      {projText && <p className="text-[13px] text-fg-muted">{projText}</p>}
      <p className="text-[11px] text-fg-subtle">The blue line is a smoothed trend that evens out day-to-day water fluctuations.</p>

      {(list.data?.weights.length ?? 0) > 0 && (
        <details className="rounded-2xl border border-line">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">History ({list.data!.weights.length})</summary>
          <div className="max-h-72 divide-y divide-line overflow-y-auto">
            {list.data!.weights.map((r) => (
              <button key={r.id} onClick={() => setEditing(r)} className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm hover:bg-muted">
                <span>{prettyDate(r.local_date)}</span>
                <span className="font-semibold tabular">
                  {conv(r.weight_kg).toFixed(1)} {u}
                </span>
              </button>
            ))}
          </div>
        </details>
      )}

      <Sheet open={open || Boolean(editing)} onOpenChange={(o) => !o && (setOpen(false), setEditing(null))} title={editing ? "Edit weigh-in" : "Log weight"}>
        <WeightForm
          key={editing?.id ?? "new"}
          units={units}
          tz={me.data?.profile.timezone ?? "UTC"}
          initial={editing}
          onDone={() => {
            setOpen(false);
            setEditing(null);
            refresh();
          }}
        />
      </Sheet>
    </Card>
  );
}

function WeightForm({ units, tz, initial, onDone }: { units: UnitSystem; tz: string; initial: WeightRow | null; onDone: () => void }) {
  const [value, setValue] = useState(initial ? displayWeightValue(initial.weight_kg, units).toFixed(1) : "");
  const [date, setDate] = useState(initial?.local_date ?? todayIn(tz));
  const [note, setNote] = useState(initial?.note ?? "");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const n = Number(value);
    const kg = units === "imperial" ? lbToKg(n) : n;
    if (!(kg > 20 && kg < 400)) return toast.error("Enter a valid weight.");
    setBusy(true);
    try {
      if (initial) await api(`/api/weight/${initial.id}`, { method: "PATCH", json: { weight_kg: kg, local_date: date, note: note || null } });
      else await api("/api/weight", { method: "POST", json: { weight_kg: kg, local_date: date, note: note || null } });
      haptic("success");
      onDone();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };
  return (
    <div className="space-y-3">
      <Field label={`Weight (${weightUnitLabel(units)})`} htmlFor="wt">
        <Input id="wt" autoFocus inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ""))} />
      </Field>
      <Field label="Date" htmlFor="wt-d">
        <Input id="wt-d" type="date" max={todayIn(tz)} value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="Note (optional)" htmlFor="wt-n">
        <Input id="wt-n" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      </Field>
      <Button className="w-full" onClick={save} loading={busy}>
        Save
      </Button>
      {initial && (
        <Button
          variant="ghost"
          className="w-full text-danger"
          onClick={async () => {
            try {
              await api(`/api/weight/${initial.id}`, { method: "DELETE" });
              onDone();
            } catch (e) {
              toast.error(errorMessage(e));
            }
          }}
        >
          <Trash2 className="h-4 w-4" /> Delete
        </Button>
      )}
    </div>
  );
}
