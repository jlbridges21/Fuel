"use client";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Camera, Check, CheckCircle2, Dumbbell, Footprints, Gauge, History, MoveRight, PlayCircle, RotateCcw, SkipForward, Trash2, Utensils, Wand2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FeedbackSheet } from "@/components/run/feedback";
import { RunSubHeader } from "@/components/run/header";
import { MoveSheet } from "@/components/run/move-sheet";
import { catOf, StatusChip, StructureView, TypeBadge, workoutSummary, type Method } from "@/components/run/ui";
import { Button, Card, cn, Input, Segmented, Skeleton } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage, newRequestId } from "@/lib/client/api";
import { feedbackOf, useRefreshRun, useRunProfile, useUnits, type RunResult, type RunWorkout } from "@/lib/client/run";
import { coachingFor } from "@/lib/run/content";
import { fuelingGuidance } from "@/lib/run/race";
import { exerciseByKey, mobilityByKey, type StrengthSession } from "@/lib/run/strength";
import { formatDistance, formatDuration, formatPace, type Units } from "@/lib/run/units";
import { typeLabel } from "@/lib/run/workout-model";

interface Detail {
  workout: RunWorkout;
  plan: { id: string; title: string; status: string; current_version: number; end_date: string } | null;
  result: RunResult | null;
  history: Array<{ id: string; scheduled_date: string; title: string; status: string; workout_results: Array<{ distance_km: number | null; moving_s: number | null; avg_pace_s_per_km: number | null; avg_hr: number | null }> }>;
  race: { id: string; name: string } | null;
  strengthLogs: Array<{ exercise_key: string; set_index: number; reps: number | null; weight_kg: number | null }>;
}

export default function WorkoutPage() {
  const { id } = useParams<{ id: string }>();
  const units = useUnits();
  const refresh = useRefreshRun();
  const prof = useRunProfile();
  const q = useQuery({ queryKey: ["run", "workout", id], queryFn: () => api<Detail>(`/api/run/workouts/${id}`) });
  const prefs = prof.data?.runner?.preferences;
  const [treadmill, setTreadmill] = useState<boolean | null>(null);
  const [method, setMethod] = useState<Method | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [modifyOpen, setModifyOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [fuelOpen, setFuelOpen] = useState(false);
  const [feedbackFor, setFeedbackFor] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  if (q.isLoading) return <div className="mx-auto max-w-xl space-y-3 p-4 pt-16"><Skeleton className="h-40" /><Skeleton className="h-64" /></div>;
  if (q.isError || !q.data)
    return (
      <div className="mx-auto max-w-xl">
        <RunSubHeader title="Workout" />
        <Card className="m-4 p-6 text-center text-sm text-fg-muted">
          {errorMessage(q.error)}
          <button className="mt-2 block w-full font-semibold text-primary" onClick={() => q.refetch()}>Try again</button>
        </Card>
      </div>
    );
  const { workout: w, result, plan } = q.data;
  const today = prof.data?.today ?? format(new Date(), "yyyy-MM-dd");
  const isTread = treadmill ?? Boolean(prefs?.treadmillDefault);
  const m: Method = method ?? ((prefs?.method as Method) ?? "pace");
  const c = catOf(w.type);
  const coaching = coachingFor(w.type);
  const zones = "zones" in w.targets ? w.targets.zones : {};
  const effortLed = "effortLed" in w.targets && w.targets.effortLed;
  const done = w.status === "completed" || w.status === "partial";
  const editable = plan?.status !== "archived" && !done && w.status !== "cancelled";
  const isRun = w.kind === "run" || w.kind === "race";

  const call = async (key: string, fn: () => Promise<unknown>, success: string) => {
    setBusy(key);
    try {
      await fn();
      toast.success(success);
      refresh();
      q.refetch();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(null);
  };
  const patch = (body: Record<string, unknown>) => api(`/api/run/workouts/${w.id}`, { method: "PATCH", json: body });
  const quickComplete = () =>
    call(
      "complete",
      async () => {
        const r = await api<{ id: string }>("/api/run/results", { method: "POST", json: { client_request_id: newRequestId(), workout_id: w.id, local_date: w.scheduled_date <= today ? w.scheduled_date : today, activity_type: w.kind === "strength" ? "strength" : w.kind === "mobility" ? "mobility" : "running", completion: "as_planned", source: "quick", distance_km: isRun ? w.planned_distance_km : null, moving_s: w.planned_duration_min ? w.planned_duration_min * 60 : null } });
        setFeedbackFor(r.id);
      },
      "Marked complete — distance and time use the plan's values; edit them if they were different.",
    );

  return (
    <div className="mx-auto max-w-xl pb-8">
      <RunSubHeader title={typeLabel(w.type)} subtitle={format(parseISO(w.scheduled_date), "EEEE, MMMM d")} />
      <div className="space-y-3 px-4">
        <Card className="overflow-hidden">
          <div className={cn("h-1.5", c.bg)} aria-hidden />
          <div className="p-4">
            <div className="flex items-center justify-between gap-2">
              <TypeBadge type={w.type} />
              <StatusChip status={w.status} suspended={w.suspended} />
            </div>
            <h1 className="mt-2 text-2xl font-extrabold leading-tight tracking-tight">{w.title}</h1>
            <div className="mt-1 text-sm text-fg-muted">{workoutSummary(w, units)}</div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-muted">
              {w.difficulty && (
                <span className="flex items-center gap-1" aria-label={`Difficulty ${w.difficulty} of 5`}>
                  Difficulty
                  {[1, 2, 3, 4, 5].map((i) => (
                    <span key={i} className={cn("h-1.5 w-3 rounded-full", i <= w.difficulty! ? c.bg : "bg-muted")} />
                  ))}
                </span>
              )}
              {w.phase && <span>{w.phase[0].toUpperCase() + w.phase.slice(1)} phase</span>}
              {w.moved_from && <span>Moved from {format(parseISO(w.moved_from), "MMM d")}</span>}
              {w.distance_estimated_km > 0.3 && <span>≈ includes estimated distance for timed steps</span>}
            </div>
            {q.data.race && (
              <Link href={`/run/races/${q.data.race.id}`} className="mt-3 block text-sm font-semibold text-primary">
                Race prep for {q.data.race.name} →
              </Link>
            )}
          </div>
        </Card>

        {w.suspended && (
          <Card className="border-warning/30 bg-warning/5 p-4 text-sm">
            <p className="font-semibold text-warning">Paused after reported pain</p>
            <p className="mt-1 text-fg-muted">Only restore this session if you&apos;re pain-free. If pain persists, please get it assessed.</p>
            <Button size="sm" variant="secondary" className="mt-3" loading={busy === "restore"} onClick={() => call("restore", () => patch({ action: "restore" }), "Session restored")}>
              Restore session
            </Button>
          </Card>
        )}

        {done && result && <ResultCard result={result} units={units} onFeedback={() => setFeedbackFor(result.id)} onDeleted={() => { refresh(); q.refetch(); }} />}

        {isRun && w.structure.length > 0 && (
          <Card className="p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold">Workout</h2>
              <Segmented size="sm" className="w-44" value={isTread ? "tread" : "out"} onChange={(v) => setTreadmill(v === "tread")} options={[{ value: "out", label: "Outdoor" }, { value: "tread", label: "Treadmill" }]} />
            </div>
            <Segmented size="sm" className="mt-3" value={m === "combined" ? "pace" : m} onChange={(v) => setMethod(v)} options={[{ value: "pace", label: isTread ? "Speed" : "Pace" }, { value: "hr", label: "Heart rate" }, { value: "effort", label: "Effort" }]} />
            {m === "hr" && !prof.data?.intensity.hr && <p className="mt-2 text-xs text-warning">Heart-rate zones aren&apos;t set up — add them in Profile → Training settings.</p>}
            {prof.data?.intensity.hr?.estimated && m === "hr" && <p className="mt-2 text-xs text-fg-subtle">HR zones use an estimated maximum ({prof.data.intensity.hr.label}).</p>}
            {effortLed && <p className="mt-2 rounded-xl bg-primary-soft/50 p-2 text-xs">Paces are broad estimates until Fuel Run has a benchmark — let effort lead.</p>}
            <div className="mt-2">
              <StructureView structure={w.structure} paces={zones} hr={prof.data?.intensity.hr ?? null} method={m} units={units} treadmill={isTread} />
            </div>
            {isTread && <p className="mt-3 rounded-xl bg-muted p-3 text-xs text-fg-muted">{coaching.treadmill}</p>}
          </Card>
        )}

        {w.kind === "strength" && w.session && <StrengthCard workout={w} session={w.session as unknown as StrengthSession} logs={q.data.strengthLogs} done={done} onSaved={() => { refresh(); q.refetch(); }} today={today} />}
        {w.kind === "mobility" && w.session && <MobilityCard routineKey={String((w.session as { routine?: string }).routine ?? "lower_mobility")} />}

        <Card className="space-y-3 p-4 text-sm">
          <h2 className="text-base font-bold">Coaching</h2>
          {w.purpose && <Section title="Why it matters">{w.purpose}</Section>}
          {isRun && (
            <>
              <Section title="How it should feel">{coaching.feel}</Section>
              <Section title="How to pace it">{coaching.howToPace}</Section>
              <Section title="Common mistakes">
                <ul className="list-disc pl-5">
                  {coaching.mistakes.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </Section>
              <Section title="When to ease off or stop">{coaching.stopIf}</Section>
              {coaching.fueling && <Section title="Fueling">{coaching.fueling}</Section>}
            </>
          )}
        </Card>

        {isRun && (w.planned_duration_min ?? 0) >= 60 && (
          <button onClick={() => setFuelOpen(true)} className="flex w-full items-center gap-3 rounded-[var(--radius-card)] border border-line bg-card p-4 text-left text-sm font-semibold">
            <Utensils className="h-5 w-5 text-primary" /> View fueling guidance
          </button>
        )}

        {editable && (
          <div className="space-y-2">
            {isRun && (
              <div className="grid grid-cols-2 gap-2">
                <Link href={`/run/log?workout=${w.id}`} className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl bg-primary font-semibold text-on-primary">
                  <PlayCircle className="h-5 w-5" /> Log results
                </Link>
                <Link href={`/run/log?workout=${w.id}&screenshot=1`} className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl bg-muted font-semibold">
                  <Camera className="h-5 w-5" /> Screenshot
                </Link>
              </div>
            )}
            {w.status !== "skipped" && w.status !== "missed" && w.scheduled_date <= today && (
              <Button variant="secondary" className="w-full" onClick={quickComplete} loading={busy === "complete"}>
                <CheckCircle2 className="h-5 w-5" /> Mark complete as planned
              </Button>
            )}
            <div className="grid grid-cols-4 gap-2">
              {w.status === "scheduled" && (
                <ActionBtn icon={MoveRight} label="Reschedule" onClick={() => setMoveOpen(true)} />
              )}
              {isRun && w.status === "scheduled" && <ActionBtn icon={Wand2} label="Modify" onClick={() => setModifyOpen(true)} />}
              {w.status === "scheduled" ? (
                <ActionBtn icon={SkipForward} label="Skip" onClick={() => confirm("Skip this workout? Fuel Run won't try to make up the distance.") && call("skip", () => patch({ action: "skip" }), "Workout skipped")} />
              ) : (
                (w.status === "skipped" || w.status === "missed") && <ActionBtn icon={RotateCcw} label="Restore" onClick={() => call("unskip", () => patch({ action: "unskip" }), "Workout restored")} />
              )}
              <ActionBtn icon={History} label="History" onClick={() => setHistoryOpen(true)} />
            </div>
          </div>
        )}
        {!editable && !done && <p className="px-1 text-center text-xs text-fg-subtle">This workout is no longer part of your active plan.</p>}
      </div>

      {editable && <MoveSheet workout={w} open={moveOpen} onOpenChange={setMoveOpen} today={today} planEnd={plan?.end_date} />}
      <Sheet open={modifyOpen} onOpenChange={setModifyOpen} title="Modify workout" description="Changes are validated and can be undone in Plan changes.">
        <div className="space-y-2 pb-2">
          {[
            { label: "Make it shorter (about 80%)", body: { action: "modify", factor: 0.8 }, key: "m80" },
            { label: "Make it much shorter (about 60%)", body: { action: "modify", factor: 0.6 }, key: "m60" },
            { label: "Change to an easy run", body: { action: "modify", convert: "easy", factor: 0.8 }, key: "easy" },
            { label: "Change to a recovery run", body: { action: "modify", convert: "recovery", factor: 0.6 }, key: "rec" },
          ].map((o) => (
            <Button key={o.key} variant="secondary" className="w-full justify-start" loading={busy === o.key} onClick={() => call(o.key, async () => { await patch(o.body); setModifyOpen(false); }, "Workout updated")}>
              {o.label}
            </Button>
          ))}
        </div>
      </Sheet>
      <Sheet open={historyOpen} onOpenChange={setHistoryOpen} title={`Past ${typeLabel(w.type).toLowerCase()}s`}>
        {q.data.history.length ? (
          <div className="divide-y divide-line pb-2">
            {q.data.history.map((h) => {
              const r = h.workout_results?.[0];
              return (
                <Link key={h.id} href={`/run/workout/${h.id}`} className="flex items-center gap-3 py-3 text-sm" onClick={() => setHistoryOpen(false)}>
                  <span className="w-20 shrink-0 text-fg-muted">{format(parseISO(h.scheduled_date), "MMM d")}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{h.title}</span>
                  <span className="tabular text-fg-muted">{r ? `${formatDistance(r.distance_km, units)}${r.avg_pace_s_per_km ? ` · ${formatPace(Number(r.avg_pace_s_per_km), units)}` : ""}` : "—"}</span>
                </Link>
              );
            })}
          </div>
        ) : (
          <p className="pb-4 text-sm text-fg-muted">No completed sessions of this type yet.</p>
        )}
      </Sheet>
      <FuelSheet open={fuelOpen} onOpenChange={setFuelOpen} minutes={w.planned_duration_min ?? 60} weightKg={prof.data?.bodyWeight.kg ?? null} />
      <FeedbackSheet resultId={feedbackFor} onClose={() => { setFeedbackFor(null); q.refetch(); }} />
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">{title}</div>
      <div className="mt-0.5 text-fg">{children}</div>
    </div>
  );
}

function ActionBtn({ icon: Icon, label, onClick }: { icon: typeof Check; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-2xl border border-line bg-card text-xs font-semibold">
      <Icon className="h-5 w-5 text-primary" />
      {label}
    </button>
  );
}

function ResultCard({ result, units, onFeedback, onDeleted }: { result: RunResult; units: Units; onFeedback: () => void; onDeleted: () => void }) {
  const fb = feedbackOf(result);
  const prov = result.provenance ?? {};
  const src = { manual: "Entered manually", screenshot: "From screenshot", garmin: "Synced from Garmin", apple_health: "Synced from Apple Health", strava: "Synced from Strava", quick: "Marked complete (planned values)" }[result.source] ?? result.source;
  const reps = (result.workout_splits ?? []).filter((s) => s.kind === "rep").sort((a, b) => a.position - b.position);
  const del = async () => {
    if (!confirm("Delete this result? The scheduled workout stays in your plan.")) return;
    try {
      await api(`/api/run/results/${result.id}`, { method: "DELETE" });
      toast.success("Result deleted");
      onDeleted();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-bold text-success">Completed</h2>
        <span className="text-xs text-fg-muted">{src}</span>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2 text-center">
        <Metric label="Distance" value={formatDistance(result.distance_km, units)} calc={prov.distance_km === "calculated"} />
        <Metric label="Time" value={result.moving_s ? formatDuration(Number(result.moving_s)) : "—"} calc={prov.moving_s === "calculated"} />
        <Metric label="Pace" value={result.avg_pace_s_per_km ? formatPace(Number(result.avg_pace_s_per_km), units) : "—"} calc={prov.avg_pace_s_per_km === "calculated"} />
      </div>
      {(result.avg_hr || result.elevation_gain_m) && (
        <div className="mt-2 flex justify-center gap-4 text-xs text-fg-muted">
          {result.avg_hr && <span>Avg HR {result.avg_hr}</span>}
          {result.max_hr && <span>Max HR {result.max_hr}</span>}
          {result.elevation_gain_m && <span>Elev. {units === "imperial" ? `${Math.round(Number(result.elevation_gain_m) / 0.3048)} ft` : `${Math.round(Number(result.elevation_gain_m))} m`}</span>}
        </div>
      )}
      {reps.length > 0 && (
        <div className="mt-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">Reps</div>
          <div className="mt-1 grid grid-cols-4 gap-1 text-center text-xs tabular">
            {reps.map((r, i) => (
              <span key={r.id} className={cn("rounded-lg bg-muted py-1", !r.completed && "opacity-40 line-through")}>
                {i + 1}: {r.duration_s ? formatDuration(Number(r.duration_s)) : "—"}
              </span>
            ))}
          </div>
        </div>
      )}
      {fb ? (
        <p className="mt-3 text-xs text-fg-muted">
          Effort {String(fb.rpe ?? "—")}/10 · {fb.difficulty === null || fb.difficulty === undefined ? "difficulty not rated" : ["much easier", "slightly easier", "as expected", "slightly harder", "much harder"][Number(fb.difficulty) + 2]} {fb.pain && fb.pain !== "none" ? `· pain: ${String(fb.pain)}` : ""}
        </p>
      ) : (
        <Button size="sm" variant="secondary" className="mt-3 w-full" onClick={onFeedback}>
          How did it feel?
        </Button>
      )}
      <button onClick={del} className="mt-3 flex items-center gap-1 text-xs font-semibold text-danger">
        <Trash2 className="h-3.5 w-3.5" /> Delete result
      </button>
    </Card>
  );
}

function Metric({ label, value, calc }: { label: string; value: string; calc?: boolean }) {
  return (
    <div className="rounded-2xl bg-muted p-2">
      <div className="text-[11px] text-fg-muted">{label}</div>
      <div className="font-bold tabular">{value}</div>
      {calc && <div className="text-[10px] text-fg-subtle">calculated</div>}
    </div>
  );
}

function StrengthCard({ workout, session, logs, done, onSaved, today }: { workout: RunWorkout; session: StrengthSession; logs: Detail["strengthLogs"]; done: boolean; onSaved: () => void; today: string }) {
  const [sets, setSets] = useState<Record<string, Array<{ reps: string; weight: string; skipped: boolean }>>>(() => Object.fromEntries(session.exercises.map((e) => [e.key, Array.from({ length: e.sets }, (_, i) => { const l = logs.find((x) => x.exercise_key === e.key && x.set_index === i); return { reps: l?.reps ? String(l.reps) : e.reps ? String(e.reps) : "", weight: l?.weight_kg ? String(l.weight_kg) : "", skipped: false }; })])));
  const [rpe, setRpe] = useState(6);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const strength_sets = Object.entries(sets).flatMap(([key, arr]) => arr.map((s, i) => ({ exercise_key: key, set_index: i, reps: s.reps ? Number(s.reps) : null, weight_kg: s.weight ? Number(s.weight) : null, skipped: s.skipped })));
      await api("/api/run/results", { method: "POST", json: { client_request_id: newRequestId(), workout_id: workout.id, local_date: workout.scheduled_date <= today ? workout.scheduled_date : today, activity_type: "strength", completion: "as_planned", source: "manual", moving_s: session.minutes * 60, strength_sets, feedback: { rpe } } });
      toast.success("Strength session logged");
      onSaved();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2">
        <Dumbbell className="h-5 w-5 text-wk-strength" />
        <h2 className="font-bold">Session · ~{session.minutes} min</h2>
      </div>
      <p className="mt-1 text-xs text-fg-muted">{session.note}</p>
      <div className="mt-3 space-y-4">
        {session.exercises.map((e) => {
          const info = exerciseByKey(e.key);
          return (
            <details key={e.key} className="rounded-2xl border border-line p-3" open={!done}>
              <summary className="cursor-pointer list-none">
                <div className="font-semibold">{e.name}</div>
                <div className="text-xs text-fg-muted">
                  {e.sets} × {e.reps ? `${e.reps} reps` : `${e.seconds} s`}
                  {e.perSide ? " each side" : ""} · rest {e.restS} s{info ? ` · ${info.muscles.join(", ")}` : ""}
                </div>
              </summary>
              {info && (
                <div className="mt-2 space-y-1 text-xs text-fg-muted">
                  <ol className="list-decimal pl-4">{info.steps.map((s) => <li key={s}>{s}</li>)}</ol>
                  <p>Avoid: {info.mistakes.join("; ")}</p>
                  {info.alternatives.length > 0 && <p>Alternatives: {info.alternatives.map((a) => exerciseByKey(a)?.name ?? a).join(", ")}</p>}
                </div>
              )}
              {!done && (
                <div className="mt-2 space-y-1.5">
                  {sets[e.key].map((s, i) => (
                    <div key={i} className="flex items-center gap-2 text-sm">
                      <span className="w-12 text-xs text-fg-muted">Set {i + 1}</span>
                      <Input aria-label={`${e.name} set ${i + 1} reps`} className="h-10" inputMode="numeric" placeholder={e.reps ? "reps" : "sec"} value={s.reps} onChange={(ev) => setSets({ ...sets, [e.key]: sets[e.key].map((x, j) => (j === i ? { ...x, reps: ev.target.value.replace(/[^0-9]/g, "") } : x)) })} />
                      <Input aria-label={`${e.name} set ${i + 1} weight kg`} className="h-10" inputMode="decimal" placeholder="kg" value={s.weight} onChange={(ev) => setSets({ ...sets, [e.key]: sets[e.key].map((x, j) => (j === i ? { ...x, weight: ev.target.value.replace(/[^0-9.]/g, "") } : x)) })} />
                      <button type="button" aria-pressed={s.skipped} onClick={() => setSets({ ...sets, [e.key]: sets[e.key].map((x, j) => (j === i ? { ...x, skipped: !x.skipped } : x)) })} className={cn("h-10 shrink-0 rounded-xl px-2 text-xs font-semibold", s.skipped ? "bg-warning/15 text-warning" : "bg-muted text-fg-muted")}>
                        {s.skipped ? "Skipped" : "Skip"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </details>
          );
        })}
      </div>
      {!done && (
        <>
          <label className="mt-4 block text-[13px] font-medium text-fg-muted" htmlFor="srpe">
            Session effort: {rpe}/10
          </label>
          <input id="srpe" type="range" min={1} max={10} value={rpe} onChange={(e) => setRpe(Number(e.target.value))} className="w-full accent-[var(--primary)]" />
          <Button className="mt-3 w-full" onClick={save} loading={busy}>
            <Check className="h-5 w-5" /> Log strength session
          </Button>
        </>
      )}
    </Card>
  );
}

function MobilityCard({ routineKey }: { routineKey: string }) {
  const r = mobilityByKey(routineKey);
  if (!r) return null;
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2">
        <Footprints className="h-5 w-5 text-wk-mobility" />
        <h2 className="font-bold">
          {r.title} · {r.minutes} min
        </h2>
      </div>
      <p className="mt-1 text-xs text-fg-muted">{r.when}. General mobility — not injury treatment.</p>
      <ol className="mt-3 space-y-2.5">
        {r.moves.map((mv, i) => (
          <li key={mv.key} className="flex gap-3 text-sm">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-bold text-primary">{i + 1}</span>
            <div>
              <div className="font-semibold">{mv.name}</div>
              <div className="text-xs text-fg-muted">
                {mv.amount} · {mv.cue}
                {mv.alternative ? ` Alternative: ${mv.alternative}.` : ""}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function FuelSheet({ open, onOpenChange, minutes, weightKg }: { open: boolean; onOpenChange: (o: boolean) => void; minutes: number; weightKg: number | null }) {
  const g = fuelingGuidance(minutes, weightKg);
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Fueling guidance" description={`For a run of about ${Math.round(minutes)} minutes`}>
      <div className="space-y-3 pb-2 text-sm">
        {[
          ["Before", g.preRace],
          ["During", g.during],
          ["Hydration", g.hydration],
          ["After", g.after],
        ].map(([t, items]) => (
          <div key={t as string}>
            <div className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">{t as string}</div>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {(items as string[]).map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
        ))}
        <p className="text-xs text-fg-muted">{g.note}</p>
        <Link href="/" className="flex items-center gap-2 font-semibold text-primary" onClick={() => document.documentElement.setAttribute("data-exp", "fuel")}>
          <Gauge className="h-4 w-4" /> See today&apos;s nutrition in Fuel
        </Link>
      </div>
    </Sheet>
  );
}
