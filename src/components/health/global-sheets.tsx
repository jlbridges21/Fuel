"use client";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Camera, Check, ChevronRight, Info, Save } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button, cn, Field, Input, Segmented, Switch, Tag } from "@/components/ui/primitives";
import { ScreenshotPicker } from "@/components/log/screenshot-picker";
import { Sheet } from "@/components/ui/sheet";
import { CALORIE_BASIS_LABEL, type Adjustment } from "@/lib/activity/adjust";
import { ACTIVITIES, ACTIVITY_FIELDS, ACTIVITY_LABEL, estimateWorkout, type Activity, type Intensity } from "@/lib/activity/exercise";
import { api, errorMessage, haptic, newRequestId } from "@/lib/client/api";
import { postOrQueue } from "@/lib/client/outbox";
import { useDay, useMe, useRefreshNutrition, useSelectedDate, type WorkoutRow } from "@/lib/client/hooks";
import { dayAdjustment, useAdjustment } from "@/lib/client/use-adjustment";
import { ActivityBonus } from "./activity-ui";
import { prettyDate, todayIn } from "@/lib/dates";
import { displayWeightValue, lbToKg, weightUnitLabel } from "@/lib/nutrition/units";
import type { ExtractedWorkout } from "@/lib/activity/screenshot";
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
      <Sheet open={req?.kind === "adjustment"} onOpenChange={(o) => !o && close()} title="Activity bonus">
        {req?.kind === "adjustment" && <AdjustmentBreakdown onClose={close} />}
      </Sheet>
    </>
  );
}

// ---------------------------------------------------------------- Weigh-in
function WeighIn({ onDone }: { onDone: () => void }) {
  const router = useRouter();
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
      const res = await postOrQueue("/api/weight", { client_request_id: newRequestId(), weight_kg: kg, local_date: date, time: time || undefined, note: note || null }, { label: `Weigh-in · ${n.toFixed(1)} ${weightUnitLabel(units)}` });
      if (res.queued) {
        toast.success("Weigh-in saved offline — it'll sync when you're back online");
        onDone();
        return;
      }
      haptic("success");
      ["weights", "progress", "day", "health-score"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      toast.success(`Saved ${n.toFixed(1)} ${weightUnitLabel(units)}`, { action: { label: "View progress", onClick: () => router.push("/progress?tab=weight") } });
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
          className="w-40 bg-transparent text-center text-5xl! font-extrabold tracking-tight tabular outline-none placeholder:text-fg-subtle"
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
  // Screenshot import (Runna, Garmin, Apple Fitness, treadmill…)
  const [shotMode, setShotMode] = useState(false);
  const [shot, setShot] = useState<ExtractedWorkout | null>(null);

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

  const applyShot = (x: ExtractedWorkout) => {
    const a: Activity = x.treadmill ? "running" : (["running", "walking", "hiking", "cycling"] as const).find((k) => k === x.activity_type) ?? "other";
    setActivity(a);
    setStatus("completed");
    setTemplateId(null);
    if (x.distance_km) setDistance(String(Math.round((units === "imperial" ? x.distance_km / 1.609344 : x.distance_km) * 100) / 100));
    const secs = x.moving_s ?? x.elapsed_s;
    if (secs) setDuration(String(Math.round((secs / 60) * 10) / 10));
    if (x.calories) {
      setOverride(true);
      setCalories(String(Math.round(x.calories)));
    }
    setShot(x);
    setShotMode(false);
    toast.success("Workout read — check the details, then save.");
  };
  const logDate = shot?.date ?? date;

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
          local_date: logDate,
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

  if (shotMode) {
    return (
      <div className="space-y-4">
        <button onClick={() => setShotMode(false)} className="flex items-center gap-1 text-sm font-semibold text-primary">
          <ArrowLeft className="h-4 w-4" /> Back
        </button>
        <ScreenshotPicker endpoint="/api/exercise/screenshot" onExtracted={applyShot} maxPhotos={me.data?.ai.maxPhotos ?? 3} available={me.data?.ai.features.run_screenshot !== false} />
      </div>
    );
  }

  if (!activity) {
    return (
      <div className="space-y-4">
        {(initialStatus ?? "completed") === "completed" && (
          <button onClick={() => setShotMode(true)} className="flex w-full items-center gap-3 rounded-2xl border border-line bg-card p-3 text-left transition active:scale-[0.99]">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Camera className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Upload screenshot</span>
              <span className="block text-sm text-fg-muted">From Runna, Garmin Connect, Apple Fitness or a treadmill</span>
            </span>
            <ChevronRight className="h-4 w-4 text-fg-subtle" />
          </button>
        )}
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
      {shot && (
        <div className="space-y-1 rounded-2xl bg-muted p-3 text-sm">
          <div className="font-semibold">
            From your screenshot{shot.source_app ? ` (${shot.source_app})` : ""} · {logDate ? prettyDate(logDate) : ""}
          </div>
          {shot.warnings.map((w) => (
            <div key={w} className="text-warning">
              {w}
            </div>
          ))}
          <div className="text-fg-muted">Check the values below before saving.</div>
        </div>
      )}
      <button onClick={() => (setActivity(null), setShot(null))} className="flex items-center gap-1 text-sm font-semibold text-primary">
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
              <span className="font-display text-2xl font-extrabold tabular">≈ {Math.round(kcal)} kcal</span>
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

function AdjustmentBreakdown({ onClose }: { onClose: () => void }) {
  const me = useMe();
  const [date] = useSelectedDate(me.data?.profile.timezone);
  const day = useDay(me.data ? date : null);
  const a = useAdjustment(me.data, day.data, date);
  if (!a) return <p className="text-sm text-fg-muted">No targets set yet.</p>;
  return <ActivityBonus a={a} onClose={onClose} />;
}
