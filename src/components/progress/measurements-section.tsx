"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Ruler, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button, Card, Field, Input, Skeleton } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { prettyDate, todayIn } from "@/lib/dates";
import { cmToIn, inToCm, type UnitSystem } from "@/lib/nutrition/units";

const SimpleLineChart = dynamic(() => import("./charts").then((m) => m.SimpleLineChart), { ssr: false, loading: () => <Skeleton className="h-40" /> });
const KINDS = ["waist", "chest", "hips", "upper arm", "thigh", "neck"];

interface Row {
  id: string;
  kind: string;
  value_cm: number;
  measured_on: string;
}

export function MeasurementsSection({ units }: { units: UnitSystem }) {
  const qc = useQueryClient();
  const me = useMe();
  const q = useQuery({ queryKey: ["measurements"], queryFn: () => api<{ measurements: Row[] }>("/api/measurements") });
  const kinds = useMemo(() => [...new Set((q.data?.measurements ?? []).map((m) => m.kind))], [q.data]);
  const [kind, setKind] = useState<string | null>(null);
  const active = kind ?? kinds[0] ?? null;
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ kind: "waist", custom: "", value: "", date: "" });
  const conv = (cm: number) => (units === "imperial" ? cmToIn(cm) : cm);
  const u = units === "imperial" ? "in" : "cm";
  const series = (q.data?.measurements ?? []).filter((m) => m.kind === active).sort((a, b) => a.measured_on.localeCompare(b.measured_on));

  const save = async () => {
    const n = Number(form.value);
    if (!(n > 0)) return toast.error("Enter a measurement.");
    const k = form.kind === "custom" ? form.custom.trim() : form.kind;
    if (!k) return toast.error("Name your measurement.");
    try {
      await api("/api/measurements", { method: "POST", json: { kind: k, value_cm: units === "imperial" ? inToCm(n) : n, measured_on: form.date || todayIn(me.data?.profile.timezone ?? "UTC") } });
      qc.invalidateQueries({ queryKey: ["measurements"] });
      setOpen(false);
      setKind(k.toLowerCase());
      setForm({ ...form, value: "" });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-bold">
          <Ruler className="h-5 w-5 text-primary" /> Measurements
        </h2>
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" /> Add
        </Button>
      </div>
      {kinds.length === 0 ? (
        <p className="text-sm text-fg-muted">Optional: track waist, hips, arms and more.</p>
      ) : (
        <>
          <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
            {kinds.map((k) => (
              <button key={k} onClick={() => setKind(k)} className={`shrink-0 rounded-full px-3 py-1.5 text-sm capitalize ${k === active ? "bg-primary text-white" : "bg-muted"}`}>
                {k}
              </button>
            ))}
          </div>
          {series.length >= 2 && <SimpleLineChart data={series.map((s) => ({ date: s.measured_on, value: conv(s.value_cm) }))} unit={u} />}
          <div className="divide-y divide-line rounded-2xl border border-line">
            {[...series].reverse().map((s) => (
              <div key={s.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                <span>{prettyDate(s.measured_on)}</span>
                <span className="flex items-center gap-2 font-semibold tabular">
                  {conv(s.value_cm).toFixed(1)} {u}
                  <button
                    aria-label="Delete measurement"
                    className="rounded-full p-1 text-fg-subtle hover:bg-muted"
                    onClick={async () => {
                      await api(`/api/measurements/${s.id}`, { method: "DELETE" }).catch((e) => toast.error(errorMessage(e)));
                      qc.invalidateQueries({ queryKey: ["measurements"] });
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </span>
              </div>
            ))}
          </div>
        </>
      )}
      <Sheet open={open} onOpenChange={setOpen} title="Add measurement">
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {[...KINDS, "custom"].map((k) => (
              <button key={k} onClick={() => setForm({ ...form, kind: k })} className={`rounded-full px-3 py-1.5 text-sm capitalize ${form.kind === k ? "bg-primary text-white" : "bg-muted"}`}>
                {k}
              </button>
            ))}
          </div>
          {form.kind === "custom" && <Input placeholder="Measurement name" value={form.custom} onChange={(e) => setForm({ ...form, custom: e.target.value })} maxLength={40} />}
          <Field label={`Value (${u})`} htmlFor="meas-v">
            <Input id="meas-v" inputMode="decimal" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value.replace(/[^\d.]/g, "") })} />
          </Field>
          <Field label="Date" htmlFor="meas-d">
            <Input id="meas-d" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </Field>
          <Button className="w-full" onClick={save}>
            Save
          </Button>
        </div>
      </Sheet>
    </Card>
  );
}
