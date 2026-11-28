"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Dumbbell, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, EmptyState, Field, Input } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage, haptic } from "@/lib/client/api";
import { useMe, useRefreshNutrition } from "@/lib/client/hooks";
import { prettyDate, todayIn } from "@/lib/dates";

const ACTIVITIES = ["walking", "running", "cycling", "strength", "swimming", "sports", "other"] as const;
const LABEL: Record<string, string> = { walking: "Walking", running: "Running", cycling: "Cycling", strength: "Strength training", swimming: "Swimming", sports: "Sports", other: "Other" };

interface Row {
  id: string;
  activity: string;
  duration_min: number | null;
  distance_km: number | null;
  calories: number | null;
  calories_source: "manual" | "estimate";
  local_date: string;
  note: string | null;
}

/** Lightweight manual exercise log. No AI. */
export function ExerciseSection() {
  const qc = useQueryClient();
  const me = useMe();
  const refreshDay = useRefreshNutrition();
  const units = me.data?.profile.units ?? "imperial";
  const q = useQuery({ queryKey: ["exercise"], queryFn: () => api<{ exercise: Row[] }>("/api/exercise") });
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ activity: "walking" as (typeof ACTIVITIES)[number], duration: "", distance: "", calories: "", date: "", note: "" });
  const [busy, setBusy] = useState(false);
  const goal = me.data?.goals[me.data.goals.length - 1];

  const save = async () => {
    setBusy(true);
    try {
      const dist = f.distance ? Number(f.distance) * (units === "imperial" ? 1.609344 : 1) : null;
      await api("/api/exercise", {
        method: "POST",
        json: {
          activity: f.activity,
          duration_min: f.duration ? Number(f.duration) : null,
          distance_km: dist,
          calories: f.calories ? Number(f.calories) : null,
          local_date: f.date || todayIn(me.data?.profile.timezone ?? "UTC"),
          note: f.note || null,
        },
      });
      haptic("success");
      qc.invalidateQueries({ queryKey: ["exercise"] });
      refreshDay();
      setOpen(false);
      setF({ ...f, duration: "", distance: "", calories: "", note: "" });
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };

  return (
    <div className="space-y-3">
      <Button className="w-full" onClick={() => setOpen(true)}>
        <Plus className="h-5 w-5" /> Log activity
      </Button>
      <p className="px-1 text-xs text-fg-muted">
        Exercise calories are estimates.{" "}
        {goal?.exercise_adjust_enabled ? "Half of logged exercise calories are added to your daily target." : (
          <>
            They don&apos;t change your calorie target unless you turn that on in <Link href="/profile/goals" className="font-semibold text-primary">Goals → Advanced</Link>.
          </>
        )}
      </p>
      {q.data?.exercise.length === 0 && <EmptyState icon={<Dumbbell className="h-7 w-7" />} title="No activities yet" body="Log walks, runs, lifting sessions and more." />}
      <div className="space-y-2">
        {q.data?.exercise.map((x) => (
          <Card key={x.id} className="flex items-center gap-3 p-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-success/10 text-success">
              <Dumbbell className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{LABEL[x.activity]}</div>
              <div className="text-xs text-fg-muted">
                {prettyDate(x.local_date)}
                {x.duration_min ? ` · ${x.duration_min} min` : ""}
                {x.distance_km ? ` · ${(units === "imperial" ? x.distance_km / 1.609344 : x.distance_km).toFixed(1)} ${units === "imperial" ? "mi" : "km"}` : ""}
                {x.calories !== null ? ` · ${Math.round(x.calories)} cal${x.calories_source === "estimate" ? " (est.)" : ""}` : ""}
              </div>
            </div>
            <button
              aria-label="Delete activity"
              className="rounded-full p-2 text-fg-subtle hover:bg-muted"
              onClick={async () => {
                await api(`/api/exercise/${x.id}`, { method: "DELETE" }).catch((e) => toast.error(errorMessage(e)));
                qc.invalidateQueries({ queryKey: ["exercise"] });
                refreshDay();
              }}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </Card>
        ))}
      </div>
      <Sheet open={open} onOpenChange={setOpen} title="Log activity">
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {ACTIVITIES.map((a) => (
              <button key={a} onClick={() => setF({ ...f, activity: a })} className={`rounded-full px-3 py-1.5 text-sm ${f.activity === a ? "bg-primary text-white" : "bg-muted"}`}>
                {LABEL[a]}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Duration (min)" htmlFor="ex-d">
              <Input id="ex-d" inputMode="numeric" value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value.replace(/[^\d.]/g, "") })} />
            </Field>
            <Field label={`Distance (${units === "imperial" ? "mi" : "km"})`} htmlFor="ex-dist">
              <Input id="ex-dist" inputMode="decimal" value={f.distance} onChange={(e) => setF({ ...f, distance: e.target.value.replace(/[^\d.]/g, "") })} />
            </Field>
          </div>
          <Field label="Calories burned (optional)" htmlFor="ex-c" hint="Leave blank to estimate from duration and your latest weight.">
            <Input id="ex-c" inputMode="numeric" value={f.calories} onChange={(e) => setF({ ...f, calories: e.target.value.replace(/[^\d.]/g, "") })} />
          </Field>
          <Field label="Date" htmlFor="ex-date">
            <Input id="ex-date" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
          <Button className="w-full" onClick={save} loading={busy}>
            Save
          </Button>
        </div>
      </Sheet>
    </div>
  );
}
