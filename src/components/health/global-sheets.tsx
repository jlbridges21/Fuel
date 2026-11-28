"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Info, Save } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button, cn, Field, Input, Segmented, Switch, Tag } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { CALORIE_BASIS_LABEL, type Adjustment } from "@/lib/activity/adjust";
import { ACTIVITIES, ACTIVITY_FIELDS, ACTIVITY_LABEL, estimateWorkout, type Activity, type Intensity } from "@/lib/activity/exercise";
import { api, errorMessage, haptic } from "@/lib/client/api";
import { useDay, useMe, useRefreshNutrition, useSelectedDate, type WorkoutRow } from "@/lib/client/hooks";
import { dayAdjustment, useAdjustment } from "@/lib/client/use-adjustment";
import { prettyDate, todayIn } from "@/lib/dates";
import { displayWeightValue, lbToKg, weightUnitLabel } from "@/lib/nutrition/units";
import { isUnusualWeight } from "@/lib/weight";
import { onOpenSheet, type SheetRequest } from "./sheet-bus";

export const ACTIVITY_EMOJI: Record<Activity, string> = {
  running: "🏃",
  walking: "🚶",
  strength: "🏋️",
  cycling: "🚴",
  swimming: "🏊",
  hiking: "🥾",
  hiit: "⚡️",
  elliptical: "🌀",
  rowing: "🚣",
  sports: "🏀",
  other: "✨",
};

/** Mounted once in the app shell. Opens Weigh-In, Workout and Adjustment sheets on request. */
export function GlobalSheets() {
  const [req, setReq] = useState<SheetRequest | null>(null);
  useEffect(() => onOpenSheet(setReq), []);
  const close = () => setReq(null);
  return (
    <>
      <Sheet open={req?.kind === "weigh"} onOpenChange={(o) => !o && close()} title="Log your weight">
        {req?.kind === "weigh" && <WeighIn onDone={close} />}
      </Sheet>
      <Sheet open={req?.kind === "workout"} onOpenChange={(o) => !o && close()} title={req?.kind === "workout" && req.status === "planned" ? "Plan a workout" : "Log a workout"}>
        {req?.kind === "workout" && <WorkoutForm initialStatus={req.status} initialActivity={req.activity as Activity | undefined} onDone={close} />}
      </Sheet>
      <Sheet open={req?.kind === "adjustment"} onOpenChange={(o) => !o && close()} title="Today's activity adjustment">
        {req?.kind === "adjustment" && <AdjustmentBreakdown />}
      </Sheet>
    </>
  );
}

// ---------------------------------------------------------------- Weigh-in
function WeighIn({ onDone }: { onDone: () => void }) {
  const me = useMe();
  const qc = useQueryClient();
  const units = me.data?.profile.units ?? "imperial";
  const tz = me.data?.profile.timezone ?? "UTC";
  const [value, setValue] = useState("");
  const [date, setDate] = useState(todayIn(tz));
  const [time, setTime] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmUnusual, setConfirmUnusual] = useState(false);
  const recent = useQuery({ queryKey: ["weights"], queryFn: () => api<{ weights: Array<{ id: string; weight_kg: number; local_date: string; excluded: boolean }> }>("/api/weight") });
  const last = recent.data?.weights.find((w) => !w.excluded);
  const n = Number(value);
  const kg = units === "imperial" ? lbToKg(n) : n;
  const valid = n > 0 && kg > 20 && kg < 400;
  const diff = valid && last ? displayWeightValue(kg, units) - displayWeightValue(last.weight_kg, units) : null;

  const save = async () => {
    if (!valid) return toast.error("Enter a valid weight.");
    if (!confirmUnusual && isUnusualWeight(kg, recent.data?.weights ?? [], date)) {
      setConfirmUnusual(true);
      return;
    }
    setBusy(true);
    try {
      await api("/api/weight", { method: "POST", json: { weight_kg: kg, local_date: date, time: time || undefined, note: note || null } });
      haptic("success");
      ["weights", "progress", "day", "health-score"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast.success(`Saved ${n.toFixed(1)} ${weightUnitLabel(units)}`, { action: { label: "View progress", onClick: () => (window.location.href = "/progress?tab=weight") } });
      onDone();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-center gap-2 py-2">
        <input
          autoFocus
          inputMode="decimal"
          aria-label={`Weight in ${weightUnitLabel(units)}`}
          placeholder={last ? displayWeightValue(last.weight_kg, units).toFixed(1) : "0.0"}
          value={value}
          onChange={(e) => {
            setValue(e.target.value.replace(/[^\d.]/g, ""));
            setConfirmUnusual(false);
          }}
          className="w-40 bg-transparent text-center text-5xl font-extrabold tracking-tight tabular outline-none placeholder:text-fg-subtle"
        />
        <span className="pb-2 text-xl font-semibold text-fg-muted">{weightUnitLabel(units)}</span>
      </div>
      {last && (
        <p className="text-center text-sm text-fg-muted">
          Previous: {displayWeightValue(last.weight_kg, units).toFixed(1)} {weightUnitLabel(units)} on {prettyDate(last.local_date)}
          {diff !== null && <span className="font-semibold"> · {diff > 0 ? "+" : diff < 0 ? "−" : "±"}{Math.abs(diff).toFixed(1)}</span>}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Date" htmlFor="wi-d">
          <Input id="wi-d" type="date" max={todayIn(tz)} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Time (optional)" htmlFor="wi-t">
          <Input id="wi-t" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
      </div>
      <Input placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} aria-label="Note" />
      {confirmUnusual && <p className="rounded-2xl bg-warning/10 p-3 text-sm text-warning">That&apos;s quite different from your recent weigh-ins. Tap Save again if it&apos;s correct.</p>}
      <Button size="lg" className="w-full" onClick={save} loading={busy} disabled={!valid}>
        <Save className="h-5 w-5" /> Save weigh-in
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------- Workouts
function WorkoutForm({ initialStatus, initialActivity, onDone }: { initialStatus?: "planned" | "completed"; initialActivity?: Activity; onDone: () => void }) {
  const me = useMe();
  const tz = me.data?.profile.timezone;
  const [date] = useSelectedDate(tz);
  const day = useDay(me.data ? date : null);
  const refresh = useRefreshNutrition();
  const qc = useQueryClient();
  const units = me.data?.profile.units ?? "imperial";
  const distUnit = units === "imperial" ? "mi" : "km";
  const toKm = (v: number) => (units === "imperial" ? v * 1.609344 : v);
  const templates = useQuery({ queryKey: ["workout-templates"], queryFn: () => api<{ templates: Array<{ id: string; name: string; activity: Activity; duration_min: number | null; distance_km: number | null; intensity: Intensity | null }> }>("/api/workout-templates") });

  const [activity, setActivity] = useState<Activity | null>(initialActivity ?? null);
  const [status, setStatus] = useState<"planned" | "completed">(initialStatus ?? "completed");
  const [distance, setDistance] = useState("");
  const [duration, setDuration] = useState("");
  const [pace, setPace] = useState("");
  const [intensity, setIntensity] = useState<Intensity>("moderate");
  const [override, setOverride] = useState(false);
  const [calories, setCalories] = useState("");
  const [saveTemplate, setSaveTemplate] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const weightKg = day.data?.weights[0]?.weight_kg ?? (me.data?.health?.starting_weight_kg ? Number(me.data.health.starting_weight_kg) : null);
  const weightFromOnboarding = !day.data?.weights.length && weightKg !== null;
  const distKm = distance ? toKm(Number(distance)) : null;
  // Running pace → duration (min per mi/km)
  const paceMin = (() => {
    const m = pace.match(/^(\d{1,2})(?::(\d{1,2}))?$/);
    return m ? Number(m[1]) + Number(m[2] ?? 0) / 60 : null;
  })();
  const durMin = duration ? Number(duration) : paceMin && distance ? paceMin * Number(distance) : null;
  const est = activity ? estimateWorkout({ activity, weightKg, durationMin: durMin, distanceKm: distKm, intensity }) : null;
  const kcal = override && calories !== "" ? Number(calories) : est?.kcal ?? null;

  const preview: Adjustment | null = useMemo(() => {
    if (!me.data || !day.data || !date || kcal === null) return null;
    return dayAdjustment(me.data, day.data, date, [{ id: "new", status, calories: kcal, calories_source: override ? "manual" : "estimate", source: "manual", activity: activity ?? undefined, duration_min: durMin }]);
  }, [me.data, day.data, date, kcal, status, override, activity, durMin]);
  const current = useAdjustment(me.data, day.data, date);

  const save = async () => {
    if (!activity || !date) return;
    if (!est && !(override && calories)) return toast.error(weightKg ? "Add a duration or distance." : "Log your weight first, or enter calories burned.");
    setBusy(true);
    try {
      await api("/api/exercise", {
        method: "POST",
        json: {
          activity,
          status,
          duration_min: durMin ? Math.round(durMin * 10) / 10 : null,
          distance_km: distKm,
          intensity: ACTIVITY_FIELDS[activity].intensity ? intensity : null,
          calories: override && calories !== "" ? Number(calories) : null,
          local_date: date,
          template_id: templateId,
        },
      });
      if (saveTemplate && templateName.trim()) {
        await api("/api/workout-templates", { method: "POST", json: { name: templateName.trim(), activity, duration_min: durMin, distance_km: distKm, intensity: ACTIVITY_FIELDS[activity].intensity ? intensity : null } }).catch(() => undefined);
        qc.invalidateQueries({ queryKey: ["workout-templates"] });
      }
      haptic("success");
      refresh();
      ["exercise", "health-score"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast.success(status === "planned" ? "Workout planned" : "Workout logged");
      onDone();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };

  if (!activity) {
    return (
      <div className="space-y-4">
        <p className="text-sm font-medium text-fg-muted">What are you doing{date && tz && date === todayIn(tz) ? " today" : ""}?</p>
        <div className="grid grid-cols-3 gap-2">
          {ACTIVITIES.map((a) => (
            <button key={a} onClick={() => setActivity(a)} className="flex flex-col items-center gap-1 rounded-2xl border border-line bg-card py-3 text-[13px] font-medium transition active:scale-[0.97]">
              <span className="text-2xl" aria-hidden>
                {ACTIVITY_EMOJI[a]}
              </span>
              {ACTIVITY_LABEL[a]}
            </button>
          ))}
        </div>
        {(templates.data?.templates.length ?? 0) > 0 && (
          <div>
            <p className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-fg-muted">Saved workouts</p>
            <div className="flex flex-wrap gap-2">
              {templates.data!.templates.map((t) => (
                <button
                  key={t.id}
                  onClick={() => {
                    setActivity(t.activity);
                    setTemplateId(t.id);
                    if (t.duration_min) setDuration(String(Math.round(t.duration_min)));
                    if (t.distance_km) setDistance(String(Math.round((units === "imperial" ? t.distance_km / 1.609344 : t.distance_km) * 10) / 10));
                    if (t.intensity) setIntensity(t.intensity);
                  }}
                  className="rounded-full bg-muted px-3 py-1.5 text-sm"
                >
                  {ACTIVITY_EMOJI[t.activity]} {t.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  const f = ACTIVITY_FIELDS[activity];
  return (
    <div className="space-y-4">
      <button onClick={() => setActivity(null)} className="flex items-center gap-1 text-sm font-semibold text-primary">
        <ArrowLeft className="h-4 w-4" /> {ACTIVITY_EMOJI[activity]} {ACTIVITY_LABEL[activity]}
      </button>
      <Segmented size="sm" value={status} onChange={setStatus} options={[{ value: "planned", label: "Planned" }, { value: "completed", label: "Completed" }]} />
      <div className="grid grid-cols-2 gap-2">
        {f.distance && (
          <Field label={`Distance (${distUnit})`} htmlFor="wo-dist">
            <Input id="wo-dist" inputMode="decimal" value={distance} onChange={(e) => setDistance(e.target.value.replace(/[^\d.]/g, ""))} />
          </Field>
        )}
        <Field label={f.pace ? "Duration (min, optional)" : "Duration (min)"} htmlFor="wo-dur">
          <Input id="wo-dur" inputMode="numeric" value={duration} onChange={(e) => setDuration(e.target.value.replace(/[^\d.]/g, ""))} />
        </Field>
        {f.pace && !duration && (
          <Field label={`Pace (min/${distUnit}, e.g. 10:30)`} htmlFor="wo-pace">
            <Input id="wo-pace" inputMode="numeric" value={pace} onChange={(e) => setPace(e.target.value.replace(/[^\d:]/g, ""))} />
          </Field>
        )}
      </div>
      {f.intensity && <Segmented size="sm" value={intensity} onChange={setIntensity} options={[{ value: "light", label: "Light" }, { value: "moderate", label: "Moderate" }, { value: "vigorous", label: "Vigorous" }]} />}

      <div className="rounded-2xl bg-muted p-4">
        {kcal !== null ? (
          <>
            <div className="flex items-baseline justify-between">
              <span className="text-sm text-fg-muted">{override ? "Calories burned (your number)" : "Estimated energy"}</span>
              <span className="text-2xl font-extrabold tabular">≈ {Math.round(kcal)} kcal</span>
            </div>
            {!override && est && (
              <p className="mt-1 text-xs text-fg-subtle">
                {est.label} ({est.low}–{est.high} kcal). {weightFromOnboarding ? "Uses your onboarding weight — weigh in for better estimates." : ""}
              </p>
            )}
            {preview && preview.mode !== "fixed" && current && (
              <div className="mt-3 border-t border-line pt-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-fg-muted">{status === "planned" ? "Planned adjustment" : "Nutrition adjustment"}</span>
                  <span className="font-semibold text-success tabular">+{Math.max(0, preview.total - current.total)} kcal</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-fg-muted">{status === "planned" ? "Planned calorie target" : "New calorie target"}</span>
                  <span className="font-semibold tabular">{preview.adjusted.calories.toLocaleString()} kcal</span>
                </div>
              </div>
            )}
            {preview?.mode === "fixed" && <p className="mt-2 text-xs text-fg-muted">Your goals stay fixed. Turn on activity adjustments in Profile → Integrations & activity.</p>}
          </>
        ) : (
          <p className="text-sm text-fg-muted">{weightKg ? "Add a duration or distance to see an estimate." : "We need your body weight to estimate — weigh in, or enter calories burned below."}</p>
        )}
      </div>

      <label className="flex items-center justify-between text-sm">
        <span>Enter calories from my watch or machine</span>
        <Switch checked={override} onChange={setOverride} label="Override calories" />
      </label>
      {override && <Input inputMode="numeric" placeholder="Active calories burned" value={calories} onChange={(e) => setCalories(e.target.value.replace(/\D/g, ""))} aria-label="Calories burned" />}

      <label className="flex items-center justify-between text-sm">
        <span>Save as a quick workout</span>
        <Switch checked={saveTemplate} onChange={setSaveTemplate} label="Save as template" />
      </label>
      {saveTemplate && <Input placeholder="Name, e.g. Easy 3-mile run" value={templateName} onChange={(e) => setTemplateName(e.target.value)} maxLength={80} />}

      <Button size="lg" className="w-full" onClick={save} loading={busy}>
        <Check className="h-5 w-5" /> {status === "planned" ? "Plan workout" : "Log workout"}
      </Button>
    </div>
  );
}

/** Complete / edit a planned workout. Completed values REPLACE the planned estimate. */
export function CompleteWorkout({ w, onDone }: { w: WorkoutRow; onDone: () => void }) {
  const me = useMe();
  const refresh = useRefreshNutrition();
  const qc = useQueryClient();
  const units = me.data?.profile.units ?? "imperial";
  const toDisp = (km: number | null) => (km === null ? "" : String(Math.round((units === "imperial" ? km / 1.609344 : km) * 100) / 100));
  const [distance, setDistance] = useState(toDisp(w.distance_km));
  const [duration, setDuration] = useState(w.duration_min ? String(Math.round(w.duration_min)) : "");
  const [calories, setCalories] = useState("");
  const [busy, setBusy] = useState(false);
  const act = async (status: "completed" | "cancelled") => {
    setBusy(true);
    try {
      const json: Record<string, unknown> = { status };
      if (status === "completed") {
        if (distance) json.distance_km = units === "imperial" ? Number(distance) * 1.609344 : Number(distance);
        if (duration) json.duration_min = Number(duration);
        if (calories) json.calories = Number(calories);
      }
      await api(`/api/exercise/${w.id}`, { method: "PATCH", json });
      haptic("success");
      refresh();
      ["exercise", "health-score"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast.success(status === "completed" ? "Nice work — workout completed" : "Planned workout removed");
      onDone();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };
  const f = ACTIVITY_FIELDS[(w.activity as Activity) ?? "other"] ?? ACTIVITY_FIELDS.other;
  return (
    <div className="space-y-3">
      <p className="text-sm text-fg-muted">Update anything that changed. Your actual workout replaces the planned estimate — it&apos;s never counted twice.</p>
      <div className="grid grid-cols-2 gap-2">
        {f.distance && (
          <Field label={`Distance (${units === "imperial" ? "mi" : "km"})`} htmlFor="cw-d">
            <Input id="cw-d" inputMode="decimal" value={distance} onChange={(e) => setDistance(e.target.value.replace(/[^\d.]/g, ""))} />
          </Field>
        )}
        <Field label="Duration (min)" htmlFor="cw-t">
          <Input id="cw-t" inputMode="numeric" value={duration} onChange={(e) => setDuration(e.target.value.replace(/[^\d.]/g, ""))} />
        </Field>
      </div>
      <Input inputMode="numeric" placeholder="Calories from watch/machine (optional)" value={calories} onChange={(e) => setCalories(e.target.value.replace(/\D/g, ""))} aria-label="Calories burned" />
      <Button className="w-full" onClick={() => act("completed")} loading={busy}>
        <Check className="h-4 w-4" /> Mark complete
      </Button>
      <Button variant="ghost" className="w-full" onClick={() => act("cancelled")} disabled={busy}>
        Didn&apos;t happen — remove plan
      </Button>
    </div>
  );
}

function AdjustmentBreakdown() {
  const me = useMe();
  const [date] = useSelectedDate(me.data?.profile.timezone);
  const day = useDay(me.data ? date : null);
  const refresh = useRefreshNutrition();
  const a = useAdjustment(me.data, day.data, date);
  const [override, setOverride] = useState<string | null>(null);
  if (!a) return <p className="text-sm text-fg-muted">No targets set yet.</p>;
  const row = (l: string, v: string, strong = false, key?: string) => (
    <div key={key ?? l} className="flex justify-between gap-3 py-1.5 text-sm">
      <span className="text-fg-muted">{l}</span>
      <span className={cn("shrink-0 tabular", strong && "font-bold")}>{v}</span>
    </div>
  );
  const d = a.detail;
  const done = d.workouts.filter((w) => w.status === "completed");
  const planned = d.workouts.filter((w) => w.status === "planned");
  const label = (w: (typeof d.workouts)[number]) => `${ACTIVITY_LABEL[w.activity as Activity] ?? "Workout"} (${CALORIE_BASIS_LABEL[w.basis].toLowerCase()})`;
  const saveOverride = async (v: number | null) => {
    try {
      await api("/api/activity/plan", { method: "PUT", json: { date, override_kcal: v } });
      setOverride(null);
      refresh();
      toast.success(v === null ? "Back to automatic" : "Activity calories set for this day");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const basisLine: Record<typeof a.basis, string> = {
    all_day: "Based on all-day active calories from your watch (your workouts are already included in it).",
    workouts: a.mode === "wearable" ? "Based on your workout calories (all-day activity is unavailable or lower)." : "Based on the workouts you completed.",
    override: "Based on the activity calories you entered for this day.",
    none: "",
  };
  return (
    <div className="space-y-3">
      <div className="divide-y divide-line rounded-2xl border border-line px-4">
        {row("Base calorie goal", `${a.base.calories.toLocaleString()} kcal`)}
        {a.mode === "wearable" && row("All-day active calories", d.activeKcal === null ? "Unavailable" : `${Math.round(d.activeKcal).toLocaleString()} kcal`)}
        {a.mode === "wearable" && d.activeKcal !== null && d.baseline > 0 && row("Already in your base goal", `− ${Math.round(d.baseline)} kcal`)}
        {done.map((w) => row(label(w), w.kcal === null ? "unknown" : `${Math.round(w.kcal).toLocaleString()} kcal`, false, w.id))}
        {d.allowance > 0 && done.length > 0 && row("Usual exercise in base goal", `− ${Math.round(d.allowance)} kcal`)}
        {planned.map((w) => row(`Planned: ${label(w)}`, w.kcal === null ? "unknown" : `${Math.round(w.kcal).toLocaleString()} kcal`, false, w.id))}
        {d.dayOverride !== null && row("Your activity calories for today", `${Math.round(d.dayOverride).toLocaleString()} kcal`)}
        {row("Eligible exercise calories", `${Math.round(d.eligibleActual).toLocaleString()} kcal`)}
        {row("Eat-back share", `${Math.round(d.pct)}%`)}
        {row("Activity adjustment", `+${a.actual.toLocaleString()} kcal`, true)}
        {a.planned > 0 && row("Planned (provisional)", `+${a.planned.toLocaleString()} kcal`, true)}
        {row("Adjusted calorie goal", `${a.adjusted.calories.toLocaleString()} kcal`, true)}
        {(a.extraProtein > 0 || a.extraCarbs > 0 || a.extraFat > 0) && row("Extra protein / carbs / fat", `+${a.extraProtein}g / +${a.extraCarbs}g / +${a.extraFat}g`)}
      </div>
      {basisLine[a.basis] && <p className="text-sm text-fg-muted">{basisLine[a.basis]}</p>}
      {a.capped && <Tag tone="warning">Limited by your daily maximum</Tag>}
      {a.note && <p className="text-sm text-fg-muted">{a.note}</p>}
      {a.mode !== "fixed" && (
        <div className="space-y-2 rounded-2xl bg-muted p-3">
          <div className="text-sm font-semibold">Set activity calories for this day</div>
          <div className="flex gap-2">
            <Input inputMode="numeric" placeholder={String(Math.round(d.eligibleActual))} value={override ?? (d.dayOverride !== null ? String(Math.round(d.dayOverride)) : "")} onChange={(e) => setOverride(e.target.value.replace(/[^\d]/g, ""))} aria-label="Activity calories for this day" />
            <Button disabled={!override} onClick={() => saveOverride(Number(override))}>
              Save
            </Button>
          </div>
          {d.dayOverride !== null && (
            <button className="text-sm font-semibold text-primary" onClick={() => saveOverride(null)}>
              Go back to automatic
            </button>
          )}
          <p className="text-xs text-fg-subtle">Replaces the calculation for this day only. Your eat-back share still applies.</p>
        </div>
      )}
      <p className="flex gap-1.5 text-xs text-fg-subtle">
        <Info className="h-3.5 w-3.5 shrink-0" /> Calories burned are estimates from your watch or our formulas. Your base goal is never changed — this adjustment is calculated fresh each day.
      </p>
    </div>
  );
}
