"use client";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { AlertTriangle, Camera, ImagePlus, Loader2, Trash2, X } from "lucide-react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { FeedbackForm, type FeedbackValue } from "@/components/run/feedback";
import { RunSubHeader } from "@/components/run/header";
import { Button, Card, cn, Field, Input, Segmented, Select, Skeleton, Switch, Textarea } from "@/components/ui/primitives";
import { api, ApiError, errorMessage, newRequestId } from "@/lib/client/api";
import { compressImage } from "@/lib/client/image";
import { useMe } from "@/lib/client/hooks";
import { useRefreshRun, type RunWorkout } from "@/lib/client/run";
import { intervalAnalysis } from "@/lib/run/analytics";
import type { ExtractedWorkout } from "@/lib/run/screenshot";
import { distUnit, formatDistance, formatDuration, formatPace, formatPaceRange, formatRepDistance, fromUnitDistance, parseDuration, parsePace, toUnitDistance, type Units, formatTimeDigits } from "@/lib/run/units";
import type { Step } from "@/lib/run/workout-model";

export default function LogPage() {
  return (
    <Suspense fallback={<Skeleton className="m-4 h-96" />}>
      <LogRun />
    </Suspense>
  );
}

interface Rep {
  distance_m: number | null;
  time: string;
  completed: boolean;
}

const blobToBase64 = (b: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(",")[1] ?? "");
  r.onerror = () => rej(new Error("Couldn't read the image."));
  r.readAsDataURL(b);
});

function LogRun() {
  const params = useSearchParams();
  const router = useRouter();
  const refresh = useRefreshRun();
  const me = useMe();
  const units: Units = me.data?.profile.units ?? "imperial";
  const today = format(new Date(), "yyyy-MM-dd");
  const [workoutId, setWorkoutId] = useState<string | null>(params.get("workout"));
  const [mode, setMode] = useState<"manual" | "screenshot">(params.get("screenshot") === "1" ? "screenshot" : "manual");
  const wq = useQuery({ queryKey: ["run", "workout", workoutId], queryFn: () => api<{ workout: RunWorkout }>(`/api/run/workouts/${workoutId}`), enabled: Boolean(workoutId) });
  const w = wq.data?.workout ?? null;
  // Candidate scheduled workouts (for screenshots / unplanned logs)
  const pq = useQuery({ queryKey: ["run", "plan", "log-candidates"], queryFn: () => api<{ workouts: RunWorkout[] }>("/api/run/plan"), enabled: !params.get("workout") });

  const [activity, setActivity] = useState("running");
  const [date, setDate] = useState(today);
  const [start, setStart] = useState("");
  const [dist, setDist] = useState("");
  const [time, setTime] = useState("");
  const [elapsed, setElapsed] = useState("");
  const [pace, setPace] = useState("");
  const [avgHr, setAvgHr] = useState("");
  const [maxHr, setMaxHr] = useState("");
  const [elev, setElev] = useState("");
  const [cal, setCal] = useState("");
  const [completion, setCompletion] = useState<"as_planned" | "modified" | "partial">("as_planned");
  const [treadmill, setTreadmill] = useState(false);
  const [notes, setNotes] = useState("");
  const [reps, setReps] = useState<Rep[] | null>(null);
  const [splits, setSplits] = useState<ExtractedWorkout["splits"]>([]);
  const [feedback, setFeedback] = useState<FeedbackValue>({});
  const [saving, setSaving] = useState(false);
  const [source, setSource] = useState<"manual" | "screenshot">("manual");
  const [extracted, setExtracted] = useState<ExtractedWorkout | null>(null);
  const prefilled = useRef(false);

  // Prefill from the scheduled workout
  useEffect(() => {
    if (!w || prefilled.current) return;
    prefilled.current = true;
    setDate(w.scheduled_date <= today ? w.scheduled_date : today);
    if (w.kind === "strength") setActivity("strength");
    const workReps: Rep[] = [];
    for (const seg of w.structure) if (seg.kind === "repeat") for (let i = 0; i < seg.times; i++) seg.steps.filter((s: Step) => s.kind === "work").forEach((s: Step) => workReps.push({ distance_m: s.distance_m ?? null, time: "", completed: true }));
    if (workReps.length >= 2 && workReps.length <= 40) setReps(workReps);
  }, [w, today]);

  const distKm = dist ? fromUnitDistance(Number(dist), units) : null;
  const movingS = parseDuration(time);
  const derivedPace = distKm && movingS ? movingS / distKm : null;

  const repTarget = useMemo(() => {
    if (!w || !("zones" in w.targets)) return null;
    for (const seg of w.structure) if (seg.kind === "repeat") { const s = seg.steps.find((x: Step) => x.kind === "work"); if (s) return w.targets.zones[s.zone] ?? null; }
    return null;
  }, [w]);
  const analysis = reps ? intervalAnalysis(reps.map((r) => ({ distance_m: r.distance_m, duration_s: parseDuration(r.time), completed: r.completed })), repTarget, reps.length) : null;

  const applyExtract = (x: ExtractedWorkout) => {
    setExtracted(x);
    setSource("screenshot");
    if (x.date) setDate(x.date);
    if (x.distance_km) setDist(String(Math.round(toUnitDistance(x.distance_km, units) * 100) / 100));
    if (x.moving_s) setTime(formatDuration(x.moving_s));
    if (x.elapsed_s) setElapsed(formatDuration(x.elapsed_s));
    if (x.pace_s_per_km) setPace(formatPace(x.pace_s_per_km, units).replace(/\/(mi|km)$/, ""));
    if (x.avg_hr) setAvgHr(String(x.avg_hr));
    if (x.max_hr) setMaxHr(String(x.max_hr));
    if (x.calories) setCal(String(Math.round(x.calories)));
    if (x.elevation_gain_m !== null) setElev(String(Math.round(units === "imperial" ? x.elevation_gain_m / 0.3048 : x.elevation_gain_m)));
    setTreadmill(x.treadmill);
    if (["running", "walking", "hiking", "cycling"].includes(x.activity_type)) setActivity(x.activity_type);
    setSplits(x.splits);
    setMode("manual");
  };

  const candidates = (pq.data?.workouts ?? []).filter((x) => (x.kind === "run" || x.kind === "race") && ["scheduled", "missed"].includes(x.status) && Math.abs(parseISO(x.scheduled_date).getTime() - parseISO(date).getTime()) <= 3 * 86_400_000);

  const save = async () => {
    setSaving(true);
    try {
      const paceKm = pace ? parsePace(pace, units) : null;
      const body = {
        client_request_id: newRequestId(),
        workout_id: workoutId,
        activity_type: activity,
        local_date: date,
        start_time: start || null,
        completion: workoutId ? completion : "unplanned",
        distance_km: distKm,
        moving_s: movingS,
        elapsed_s: parseDuration(elapsed),
        pace_s_per_km: !movingS || !distKm ? paceKm : null,
        avg_hr: avgHr ? Number(avgHr) : null,
        max_hr: maxHr ? Number(maxHr) : null,
        elevation_gain_m: elev ? (units === "imperial" ? Number(elev) * 0.3048 : Number(elev)) : null,
        calories: cal ? Number(cal) : null,
        source,
        treadmill,
        notes: notes || null,
        splits: [...(reps ?? []).filter((r) => parseDuration(r.time)).map((r) => ({ kind: "rep" as const, distance_m: r.distance_m, duration_s: parseDuration(r.time), completed: r.completed })), ...splits],
        feedback: { ...feedback, context: [...(feedback.context ?? []), ...(treadmill && !(feedback.context ?? []).includes("treadmill") ? ["treadmill"] : [])] },
      };
      const r = await api<{ id: string; adjustments?: { applied: number; proposed: number } }>("/api/run/results", { method: "POST", json: body });
      const a = r.adjustments;
      toast.success("Workout saved", { description: a && (a.applied || a.proposed) ? `Fuel Run ${a.applied ? "adjusted your plan" : ""}${a.applied && a.proposed ? " and " : ""}${a.proposed ? "has a suggestion for you" : ""}.` : undefined });
      refresh();
      router.replace(workoutId ? `/run/workout/${workoutId}` : "/run");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : errorMessage(e));
    }
    setSaving(false);
  };

  const valid = (distKm !== null && distKm > 0) || movingS !== null || activity === "strength";

  return (
    <div className="mx-auto max-w-xl pb-32">
      <RunSubHeader title={w ? `Log ${w.title}` : "Log a workout"} subtitle={w ? format(parseISO(w.scheduled_date), "EEEE, MMM d") : "Planned or unplanned"} />
      <div className="space-y-4 px-4">
        <Segmented value={mode} onChange={setMode} options={[{ value: "manual", label: "Enter details" }, { value: "screenshot", label: "From screenshot" }]} />
        {mode === "screenshot" ? (
          <ScreenshotPicker onExtracted={applyExtract} maxPhotos={me.data?.ai.maxPhotos ?? 3} available={me.data?.ai.features.run_screenshot !== false} />
        ) : (
          <>
            {extracted && (
              <Card className="space-y-1 border-primary/30 bg-primary-soft/40 p-3 text-sm">
                <div className="font-semibold">Review the extracted values{extracted.source_app ? ` from ${extracted.source_app}` : ""}</div>
                <p className="text-fg-muted">Check and correct anything that looks off — nothing is saved until you tap Save.</p>
                {extracted.warnings.map((x) => (
                  <p key={x} className="flex gap-1.5 text-warning">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {x}
                  </p>
                ))}
              </Card>
            )}
            {!params.get("workout") && (
              <Field label="Scheduled workout" htmlFor="sw" hint="Link this to a planned session, or save it as an unplanned workout.">
                <Select id="sw" value={workoutId ?? ""} onChange={(e) => setWorkoutId(e.target.value || null)}>
                  <option value="">Unplanned workout</option>
                  {candidates.map((c) => (
                    <option key={c.id} value={c.id}>
                      {format(parseISO(c.scheduled_date), "EEE MMM d")} — {c.title}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {!workoutId && (
              <Field label="Activity" htmlFor="act">
                <Select id="act" value={activity} onChange={(e) => setActivity(e.target.value)}>
                  {["running", "walking", "hiking", "cycling", "strength", "swimming", "elliptical", "rowing", "hiit", "other"].map((a) => (
                    <option key={a} value={a}>
                      {a[0].toUpperCase() + a.slice(1)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Date" htmlFor="dt">
                <Input id="dt" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <Field label="Start time (optional)" htmlFor="st">
                <Input id="st" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
              </Field>
            </div>
            {activity !== "strength" && (
              <div className="grid grid-cols-2 gap-3">
                <Field label={`Distance (${distUnit(units)})`} htmlFor="ds">
                  <Input id="ds" inputMode="decimal" value={dist} onChange={(e) => setDist(e.target.value.replace(/[^0-9.]/g, ""))} placeholder={w?.planned_distance_km ? String(Math.round(toUnitDistance(w.planned_distance_km, units) * 10) / 10) : "0.0"} />
                </Field>
                <Field label="Moving time" htmlFor="tm" hint={time && !movingS ? "h:mm:ss or mm:ss" : undefined}>
                  <Input id="tm" inputMode="numeric" value={time} onChange={(e) => setTime(formatTimeDigits(e.target.value))} placeholder="h:mm:ss" />
                </Field>
              </div>
            )}
            {activity === "strength" && (
              <Field label="Duration" htmlFor="tm2">
                <Input id="tm2" inputMode="numeric" value={time} onChange={(e) => setTime(e.target.value)} placeholder="mm:ss" />
              </Field>
            )}
            {derivedPace ? (
              <p className="text-sm text-fg-muted">
                Average pace <span className="font-semibold text-fg">{formatPace(derivedPace, units)}</span> <span className="text-xs">(calculated)</span>
              </p>
            ) : (
              activity !== "strength" && (
                <Field label={`Average pace (per ${distUnit(units)}, if you don't have both distance and time)`} htmlFor="pc">
                  <Input id="pc" inputMode="numeric" value={pace} onChange={(e) => setPace(e.target.value)} placeholder="m:ss" />
                </Field>
              )
            )}
            <details className="rounded-2xl border border-line bg-card p-3">
              <summary className="cursor-pointer text-sm font-semibold">More details (optional)</summary>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Field label="Elapsed time" htmlFor="el">
                  <Input id="el" inputMode="numeric" value={elapsed} onChange={(e) => setElapsed(formatTimeDigits(e.target.value))} placeholder="h:mm:ss" />
                </Field>
                <Field label="Calories" htmlFor="cl" hint="If your watch reports them">
                  <Input id="cl" inputMode="numeric" value={cal} onChange={(e) => setCal(e.target.value.replace(/[^0-9]/g, ""))} />
                </Field>
                <Field label="Avg heart rate" htmlFor="ah">
                  <Input id="ah" inputMode="numeric" value={avgHr} onChange={(e) => setAvgHr(e.target.value.replace(/[^0-9]/g, ""))} />
                </Field>
                <Field label="Max heart rate" htmlFor="mh">
                  <Input id="mh" inputMode="numeric" value={maxHr} onChange={(e) => setMaxHr(e.target.value.replace(/[^0-9]/g, ""))} />
                </Field>
                <Field label={`Elevation gain (${units === "imperial" ? "ft" : "m"})`} htmlFor="ev">
                  <Input id="ev" inputMode="numeric" value={elev} onChange={(e) => setElev(e.target.value.replace(/[^0-9]/g, ""))} />
                </Field>
                <div className="flex items-end justify-between gap-2 pb-2">
                  <span className="text-sm font-medium">Treadmill</span>
                  <Switch checked={treadmill} onChange={setTreadmill} label="Treadmill" />
                </div>
              </div>
            </details>
            {workoutId && (
              <Field label="How did it go?" htmlFor="cmp">
                <Segmented size="sm" value={completion} onChange={setCompletion} options={[{ value: "as_planned", label: "As planned" }, { value: "modified", label: "Modified" }, { value: "partial", label: "Partial" }]} />
              </Field>
            )}

            {reps && (
              <Card className="p-3">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-semibold">Interval reps (optional)</div>
                  {repTarget && <span className="text-xs text-fg-muted">Target {formatPaceRange(repTarget, units)}</span>}
                </div>
                <div className="mt-2 space-y-1.5">
                  {reps.map((r, i) => (
                    <div key={i} className="flex items-center gap-2 text-sm">
                      <span className="w-16 shrink-0 text-xs text-fg-muted">
                        #{i + 1} {r.distance_m ? formatRepDistance(r.distance_m, units) : ""}
                      </span>
                      <Input aria-label={`Rep ${i + 1} time`} className="h-10" inputMode="numeric" placeholder="m:ss" value={r.time} onChange={(e) => setReps(reps.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)))} />
                      <button type="button" onClick={() => setReps(reps.map((x, j) => (j === i ? { ...x, completed: !x.completed } : x)))} aria-pressed={!r.completed} className={cn("h-10 shrink-0 rounded-xl px-2 text-xs font-semibold", r.completed ? "bg-muted text-fg-muted" : "bg-warning/15 text-warning")}>
                        {r.completed ? "Done" : "Not done"}
                      </button>
                    </div>
                  ))}
                </div>
                {analysis && (
                  <p className="mt-2 text-xs text-fg-muted">
                    {analysis.completed}/{reps.length} reps · average {formatPace(analysis.avgPace, units)} · {analysis.consistency}
                    {analysis.tooFast ? ` · ${analysis.tooFast} faster than target — controlled is better than fast` : ""}
                  </p>
                )}
              </Card>
            )}

            {splits.length > 0 && (
              <Card className="p-3">
                <div className="text-sm font-semibold">Splits from screenshot</div>
                <div className="mt-2 space-y-1">
                  {splits.map((s, i) => (
                    <div key={i} className="flex items-center gap-2 text-sm tabular">
                      <span className="w-20 text-fg-muted">{s.distance_m ? formatDistance(s.distance_m / 1000, units, 2) : `Split ${i + 1}`}</span>
                      <span className="flex-1">{s.duration_s ? formatDuration(s.duration_s) : "—"}</span>
                      <button onClick={() => setSplits(splits.filter((_, j) => j !== i))} className="rounded-full p-1.5 text-fg-subtle" aria-label={`Remove split ${i + 1}`}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            <Card className="p-4">
              <h2 className="mb-3 font-bold">How did it feel?</h2>
              <FeedbackForm value={feedback} onChange={setFeedback} />
            </Card>
            <Textarea rows={2} maxLength={1000} placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Workout notes" />
          </>
        )}
      </div>
      {mode === "manual" && (
        <div className="pb-safe fixed inset-x-0 bottom-0 z-20 border-t border-line bg-[var(--nav-bg)] backdrop-blur-xl">
          <div className="mx-auto max-w-xl px-4 py-3">
            <Button className="w-full" size="lg" onClick={save} loading={saving} disabled={!valid || (wq.isLoading && Boolean(workoutId))}>
              Save workout
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function ScreenshotPicker({ onExtracted, maxPhotos, available }: { onExtracted: (x: ExtractedWorkout) => void; maxPhotos: number; available: boolean }) {
  const [files, setFiles] = useState<Array<{ url: string; blob: Blob }>>([]);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const add = async (list: FileList | null) => {
    if (!list) return;
    const next = [...files];
    for (const f of Array.from(list).slice(0, maxPhotos - files.length)) {
      try {
        const blob = await compressImage(f, "label");
        next.push({ url: URL.createObjectURL(blob), blob });
      } catch (e) {
        toast.error(errorMessage(e));
      }
    }
    setFiles(next);
  };
  const analyze = async () => {
    setBusy(true);
    try {
      const images = await Promise.all(files.map(async (f) => ({ base64: await blobToBase64(f.blob), mediaType: "image/jpeg" as const })));
      const r = await api<{ extracted: ExtractedWorkout }>("/api/run/screenshot", { method: "POST", json: { images } });
      if (!r.extracted.is_workout) toast.error("That doesn't look like a workout summary. Try another screenshot or enter details manually.");
      else onExtracted(r.extracted);
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };
  if (!available) return <Card className="p-4 text-sm text-fg-muted">Screenshot analysis is unavailable right now (AI paused or not configured). You can still enter your workout manually.</Card>;
  return (
    <div className="space-y-3">
      <p className="text-sm text-fg-muted">Add up to {maxPhotos} screenshots of the same workout (Garmin Connect, Strava, Apple Fitness, treadmill…). Images are analysed and then discarded — they aren&apos;t stored.</p>
      <div className="grid grid-cols-3 gap-2">
        {files.map((f, i) => (
          <div key={f.url} className="relative aspect-[9/16] overflow-hidden rounded-2xl border border-line bg-muted">
            <Image src={f.url} alt={`Screenshot ${i + 1}`} fill unoptimized className="object-cover" />
            <button className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white" onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label={`Remove screenshot ${i + 1}`}>
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
        {files.length < maxPhotos && (
          <button onClick={() => input.current?.click()} className="flex aspect-[9/16] flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-line text-sm font-semibold text-fg-muted">
            <ImagePlus className="h-6 w-6" /> Add
          </button>
        )}
      </div>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { void add(e.target.files); e.target.value = ""; }} />
      <Button className="w-full" size="lg" disabled={!files.length || busy} onClick={analyze}>
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />} {busy ? "Reading your screenshots…" : "Extract workout"}
      </Button>
    </div>
  );
}
