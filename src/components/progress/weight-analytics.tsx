"use client";
import { exportCsv } from "@/lib/native/share";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, EyeOff, Plus, Scale, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { openSheet } from "@/components/health/sheet-bus";
import { Button, Card, cn, Field, Input, Skeleton, Switch, Tag } from "@/components/ui/primitives";
import { ProgressBar } from "@/components/ui/rings";
import { Sheet } from "@/components/ui/sheet";
import { SwipeRow } from "@/components/ui/swipe-row";
import { deleteWithUndo, restoreItem } from "@/lib/client/undo";
import { api, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { prettyDate, todayIn } from "@/lib/dates";
import { projectGoal, smoothWeights } from "@/lib/nutrition/trends";
import { displayWeightValue, lbToKg, weightUnitLabel } from "@/lib/nutrition/units";
import { goalProgress, rangeStart, WEIGHT_RANGES, weightStats } from "@/lib/weight";

const WeightChart = dynamic(() => import("./charts").then((m) => m.WeightChart), { ssr: false, loading: () => <Skeleton className="h-[240px]" /> });

interface Row {
  id: string;
  weight_kg: number;
  local_date: string;
  measured_at: string;
  note: string | null;
  source: "manual" | "apple_health" | "garmin";
  excluded: boolean;
}
const SRC = { manual: "Manual", apple_health: "Apple Health", garmin: "Garmin" };

export function WeightAnalytics() {
  const me = useMe();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["weights"], queryFn: () => api<{ weights: Row[] }>("/api/weight") });
  const [range, setRange] = useState<string>("3m");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [showTrend, setShowTrend] = useState(true);
  const removeWeight = useRemoveWeight();
  const [editing, setEditing] = useState<Row | null>(null);
  const units = me.data?.profile.units ?? "imperial";
  const u = weightUnitLabel(units);
  const conv = (kg: number) => displayWeightValue(kg, units);
  const today = todayIn(me.data?.profile.timezone ?? "UTC");
  const all = useMemo(() => [...(q.data?.weights ?? [])].sort((a, b) => a.measured_at.localeCompare(b.measured_at)), [q.data]);
  const first = all[0]?.local_date ?? null;
  const start = range === "custom" ? from || first || today : rangeStart(range, today, first);
  const end = range === "custom" ? to || today : today;
  const stats = weightStats(all, start, end);
  const goalType = me.data?.health?.goal ?? null;
  const target = me.data?.health?.target_weight_kg ? Number(me.data.health.target_weight_kg) : null;
  const startWeight = me.data?.health?.starting_weight_kg ? Number(me.data.health.starting_weight_kg) : all.find((w) => !w.excluded)?.weight_kg ?? null;
  const allSmoothed = smoothWeights(all.filter((w) => !w.excluded).map((w) => ({ date: w.local_date, weight_kg: w.weight_kg })));
  const current = allSmoothed.length ? allSmoothed[allSmoothed.length - 1].weight_kg : null;
  const gp = goalProgress(startWeight, current, target, goalType);
  const proj = projectGoal(allSmoothed, goalType === "maintain" ? null : target);
  const chartData = allSmoothed.filter((p) => p.date >= start && p.date <= end).map((p) => ({ date: p.date, weight: conv(p.weight_kg), trend: conv(p.trend) }));

  if (q.isLoading) return <Skeleton className="h-96" />;

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-xs text-fg-muted">Current weight</div>
            <div className="font-display text-3xl font-extrabold tabular">{current === null ? "—" : `${conv(current).toFixed(1)} ${u}`}</div>
            {stats.change !== null && (
              <div className="text-sm text-fg-muted tabular">
                {stats.change > 0 ? "+" : stats.change < 0 ? "−" : "±"}
                {Math.abs(conv(stats.change)).toFixed(1)} {u} over this period
              </div>
            )}
          </div>
          <Button size="sm" onClick={() => openSheet({ kind: "weigh" })}>
            <Plus className="h-4 w-4" /> Weigh in
          </Button>
        </div>

        <div className="no-scrollbar -mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1" role="radiogroup" aria-label="Date range">
          {WEIGHT_RANGES.map((r) => (
            <button key={r.key} role="radio" aria-checked={range === r.key} onClick={() => setRange(r.key)} className={cn("shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold", range === r.key ? "bg-primary text-white" : "bg-muted text-fg-muted")}>
              {r.label}
            </button>
          ))}
        </div>
        {range === "custom" && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Input type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} aria-label="Start date" />
            <Input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} aria-label="End date" />
          </div>
        )}

        <div className="mt-3">
          {chartData.length >= 2 ? (
            <WeightChart data={chartData} target={target !== null && goalType !== "maintain" ? conv(target) : null} unit={u} showTrend={showTrend} />
          ) : (
            <p className="py-10 text-center text-sm text-fg-muted">{chartData.length ? "One weigh-in in this range — add more to see a chart." : "No weigh-ins in this range."}</p>
          )}
        </div>
        <label className="mt-1 flex items-center justify-between text-sm">
          <span className="text-fg-muted">Smoothed trend line</span>
          <Switch checked={showTrend} onChange={setShowTrend} label="Show trend" />
        </label>
      </Card>

      <Card className="grid grid-cols-3 gap-2 p-4 text-center">
        {[
          ["Start", stats.start],
          ["End", stats.end],
          ["Change", stats.change, true],
          ["High", stats.high],
          ["Low", stats.low],
          ["Average", stats.avg],
        ].map(([l, v, signed]) => (
          <div key={l as string} className="rounded-2xl bg-muted py-2">
            <div className="font-bold tabular">{v === null ? "—" : `${signed && (v as number) > 0 ? "+" : ""}${conv(v as number).toFixed(1)}`}</div>
            <div className="text-[11px] text-fg-muted">{l as string}</div>
          </div>
        ))}
        <div className="col-span-3 text-sm text-fg-muted">
          {stats.weeklyRate === null ? "Not enough weigh-ins yet for a reliable weekly trend." : `Trend ≈ ${stats.weeklyRate > 0 ? "+" : "−"}${Math.abs(conv(stats.weeklyRate)).toFixed(2)} ${u}/week (smoothed)`}
          {` · ${stats.count} weigh-in${stats.count === 1 ? "" : "s"}`}
          {stats.changePct !== null && ` · ${stats.changePct > 0 ? "+" : ""}${stats.changePct.toFixed(1)}%`}
        </div>
      </Card>

      {gp.kind !== "none" && (
        <Card className="space-y-2 p-4">
          <div className="flex items-center gap-2 font-semibold">
            <Scale className="h-5 w-5 text-primary" /> {gp.kind === "maintenance" ? "Maintenance range" : "Goal progress"}
          </div>
          {gp.kind === "directional" ? (
            <>
              <ProgressBar value={(gp.pct ?? 0) / 100} />
              <div className="flex justify-between text-sm tabular">
                <span>Start {conv(gp.start!).toFixed(1)}</span>
                <span className="font-semibold">{Math.round(gp.pct ?? 0)}%</span>
                <span>Goal {conv(gp.goal!).toFixed(1)}</span>
              </div>
              <p className="text-sm text-fg-muted">
                {Math.abs(conv(gp.remaining!)).toFixed(1)} {u} to go.{" "}
                {proj.status === "ok"
                  ? `At your current trend, roughly ${prettyDate(proj.earliest)} – ${prettyDate(proj.latest)}.`
                  : proj.status === "wrong_direction"
                    ? "Your recent trend is moving away from your goal, so there's no projection right now."
                    : proj.status === "reached"
                      ? "You've reached your goal."
                      : "More weigh-ins over a few weeks will allow a projection."}
              </p>
            </>
          ) : (
            <p className="text-sm text-fg-muted">
              {gp.withinRange ? "Within" : "Outside"} ±{conv(1.5).toFixed(1)} {u} of {conv(gp.goal!).toFixed(1)} {u}. Day-to-day changes are normal — the trend matters most.
            </p>
          )}
          <p className="text-xs text-fg-subtle">Scale weight can&apos;t show fat vs. muscle changes.</p>
        </Card>
      )}

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <span className="font-bold">History</span>
          <button onClick={() => exportCsv(`/api/export?type=weight&from=${start}&to=${end}`, "weight.csv").catch((e) => toast.error(errorMessage(e)))} className="flex items-center gap-1 text-sm font-semibold text-primary">
            <Download className="h-4 w-4" /> Export
          </button>
        </div>
        <div className="max-h-96 divide-y divide-line overflow-y-auto border-t border-line">
          {[...all].reverse().filter((w) => w.local_date >= start && w.local_date <= end).map((w, i, arr) => {
            const prev = arr.slice(i + 1).find((x) => !x.excluded);
            const d = prev && !w.excluded ? w.weight_kg - prev.weight_kg : null;
            return (
              <SwipeRow key={w.id} className="rounded-none" surface="bg-card" actionLabel="Delete" onAction={() => removeWeight(w)}>
              <button onClick={() => setEditing(w)} className={cn("flex min-h-11 w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-muted", w.excluded && "opacity-50")}>
                <span className="flex-1">
                  {prettyDate(w.local_date)}
                  <span className="ml-1.5">
                    <Tag className="px-1.5 py-0">{SRC[w.source]}</Tag>
                  </span>
                  {w.note && <span className="block truncate text-xs text-fg-muted">{w.note}</span>}
                </span>
                {d !== null && <span className="text-xs text-fg-muted tabular">{d > 0 ? "+" : d < 0 ? "−" : "±"}{Math.abs(conv(d)).toFixed(1)}</span>}
                <span className="font-semibold tabular">
                  {conv(w.weight_kg).toFixed(1)} {u}
                </span>
              </button>
              </SwipeRow>
            );
          })}
        </div>
      </Card>

      <Sheet open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)} title="Weigh-in">
        {editing && (
          <EditWeigh
            row={editing}
            units={units}
            onDelete={() => {
              setEditing(null);
              removeWeight(editing);
            }}
            onDone={() => {
              setEditing(null);
              ["weights", "progress", "day", "health-score"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
            }}
          />
        )}
      </Sheet>
    </div>
  );
}

/** Remove a weigh-in, with Undo. */
function useRemoveWeight() {
  const qc = useQueryClient();
  return (row: Row) =>
    void deleteWithUndo({
      label: "Weigh-in deleted",
      hide: () => {
        void qc.cancelQueries({ queryKey: ["weights"] });
        const before = qc.getQueriesData<{ weights: Row[] }>({ queryKey: ["weights"] });
        for (const [key, d] of before) if (d?.weights) qc.setQueryData(key, { ...d, weights: d.weights.filter((w) => w.id !== row.id) });
        return () => before.forEach(([key, d]) => qc.setQueryData(key, d));
      },
      remove: () => api(`/api/weight/${row.id}`, { method: "DELETE" }),
      restore: () => restoreItem("weight", row.id),
      settled: () => ["weights", "progress", "day", "health-score"].forEach((k) => qc.invalidateQueries({ queryKey: [k] })),
    });
}

function EditWeigh({ row, units, onDone, onDelete }: { row: Row; units: "imperial" | "metric"; onDone: () => void; onDelete: () => void }) {
  const [v, setV] = useState(displayWeightValue(row.weight_kg, units).toFixed(1));
  const [date, setDate] = useState(row.local_date);
  const [note, setNote] = useState(row.note ?? "");
  const manual = row.source === "manual";
  const save = async (extra?: Record<string, unknown>) => {
    try {
      const n = Number(v);
      await api(`/api/weight/${row.id}`, { method: "PATCH", json: extra ?? { weight_kg: units === "imperial" ? lbToKg(n) : n, local_date: date, note: note || null } });
      onDone();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <div className="space-y-3">
      {!manual && <p className="rounded-2xl bg-muted p-3 text-sm text-fg-muted">Imported from {SRC[row.source]}. You can exclude it from your charts without changing the original.</p>}
      {manual && (
        <>
          <Field label={`Weight (${weightUnitLabel(units)})`} htmlFor="ew-v">
            <Input id="ew-v" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.]/g, ""))} />
          </Field>
          <Field label="Date" htmlFor="ew-d">
            <Input id="ew-d" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Input placeholder="Note" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
          <Button className="w-full" onClick={() => save()}>
            Save
          </Button>
        </>
      )}
      <Button variant="secondary" className="w-full" onClick={() => save({ excluded: !row.excluded })}>
        <EyeOff className="h-4 w-4" /> {row.excluded ? "Include in charts" : "Exclude from charts"}
      </Button>
      <Button
        variant="ghost"
        className="w-full text-danger"
        onClick={onDelete}
      >
        <Trash2 className="h-4 w-4" /> Delete
      </Button>
    </div>
  );
}
