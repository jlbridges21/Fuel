"use client";
import { format, parseISO } from "date-fns";
import { AlertTriangle, Camera, CalendarRange, ChevronRight, Flag, Info, LifeBuoy, Plus, ShieldAlert, Sparkles, Trophy, Undo2, Utensils } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { FeedbackSheet } from "@/components/run/feedback";
import { RunHeader } from "@/components/run/header";
import { MoveSheet } from "@/components/run/move-sheet";
import { catOf, headlineTarget, phaseLabel, RunEmpty, StatusChip, StructureBar, WorkoutIcon, WorkoutRow, workoutSummary } from "@/components/run/ui";
import { Button, Card, cn, Skeleton } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage, haptic } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { useRefreshRun, useRunToday, useUnits, type Adjustment, type RunWorkout, type TodayResponse } from "@/lib/client/run";
import { MOBILITY } from "@/lib/run/strength";
import { formatDistance, formatDuration, formatPace } from "@/lib/run/units";

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default function RunTodayPage() {
  const me = useMe();
  const router = useRouter();
  const q = useRunToday(Boolean(me.data));
  const units = useUnits();
  const name = me.data?.profile.display_name?.split(" ")[0];

  useEffect(() => {
    if (q.data && !q.isFetching && q.data.onboarding !== "completed") router.replace("/run/onboarding");
  }, [q.data, q.isFetching, router]);

  const d = q.data;
  return (
    <div className="mx-auto max-w-xl">
      <RunHeader
        subtitle={`${greeting()}${name ? `, ${name}` : ""}`}
        right={
          d?.race && d.race.daysUntil >= 0 ? (
            <Link href={`/run/races/${d.race.id}`} className="flex items-center gap-1 rounded-full bg-card px-3 py-1.5 text-sm font-bold shadow-[var(--shadow)]" aria-label={`${d.race.daysUntil} days until ${d.race.name}`}>
              <Flag className="h-4 w-4 text-wk-race" /> {d.race.daysUntil}d
            </Link>
          ) : null
        }
      />
      <div className="space-y-3 px-4 pt-1">
        {q.isLoading || !d || d.onboarding !== "completed" ? (
          <TodaySkeleton />
        ) : q.isError ? (
          <Card className="p-6 text-center text-sm text-fg-muted">
            {errorMessage(q.error)}
            <button className="mt-2 block w-full font-semibold text-primary" onClick={() => q.refetch()}>
              Try again
            </button>
          </Card>
        ) : !d.plan ? (
          <Card>
            <RunEmpty icon={CalendarRange} title="No active training plan" body="Build a personalised plan for a race or a running goal. It takes about five minutes." action={<Button onClick={() => router.push("/run/onboarding?new=1")}>Create a plan</Button>} />
          </Card>
        ) : (
          <TodayContent d={d} units={units} />
        )}
      </div>
    </div>
  );
}

function TodayContent({ d, units }: { d: TodayResponse; units: "imperial" | "metric" }) {
  const refresh = useRefreshRun();
  const [feedbackFor, setFeedbackFor] = useState<string | null>(null);
  const [moving, setMoving] = useState<RunWorkout | null>(null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const runs = d.todayWorkouts.filter((w) => w.kind === "run" || w.kind === "race");
  const extras = d.todayWorkouts.filter((w) => w.kind !== "run" && w.kind !== "race");
  const pct = d.week.plannedKm > 0 ? Math.min(100, Math.round((d.week.completedKm / d.week.plannedKm) * 100)) : 0;

  const resume = async () => {
    try {
      const r = await api<{ eased: boolean }>("/api/run/plan", { method: "POST", json: { action: "resume" } });
      toast.success(r.eased ? "Welcome back — the first days are eased" : "Plan resumed");
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <>
      {d.plan!.status === "paused" && (
        <Card className="flex items-center gap-3 border-warning/30 bg-warning/5 p-4">
          <LifeBuoy className="h-6 w-6 shrink-0 text-warning" />
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-semibold">Training plan paused</div>
            <div className="text-fg-muted">{d.pause?.end_date ? `Until ${format(parseISO(d.pause.end_date), "MMM d")}. ` : ""}Sessions are kept; resume when you&apos;re ready.</div>
          </div>
          <Button size="sm" onClick={resume}>
            Resume
          </Button>
        </Card>
      )}

      {d.proposals.map((p) => (
        <ProposalCard key={p.id} p={p} />
      ))}

      {d.race && d.race.daysUntil >= 0 && (
        <Link href={`/run/races/${d.race.id}`} className="block">
          <Card className="relative overflow-hidden p-4">
            <div className="absolute -right-6 -top-6 h-28 w-28 rounded-full bg-primary/10" aria-hidden />
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-primary dark:text-primary-bright">
              <Trophy className="h-4 w-4" /> {d.race.label}
            </div>
            <div className="mt-1 text-xl font-extrabold tracking-tight">{d.race.daysUntil === 0 ? "Race day!" : `Race day in ${d.race.daysUntil} day${d.race.daysUntil === 1 ? "" : "s"}`}</div>
            <div className="text-sm text-fg-muted">
              {d.race.name}
              {d.plan!.week && d.plan!.totalWeeks ? ` · Week ${d.plan!.week} of ${d.plan!.totalWeeks}` : ""}
              {d.plan!.phase ? ` · ${phaseLabel(d.plan!.phase)}` : ""}
            </div>
            {d.race.target_time_s && <div className="mt-1 text-sm font-semibold">Target: {formatDuration(Number(d.race.target_time_s))}</div>}
            {d.race.daysUntil <= 7 && <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-primary-soft px-2.5 py-1 text-xs font-semibold text-primary dark:text-primary-bright">Race week — see your prep <ChevronRight className="h-3 w-3" /></div>}
          </Card>
        </Link>
      )}
      {!d.race && d.plan && (
        <div className="px-1 text-sm text-fg-muted">
          <span className="font-semibold text-fg">{d.plan.title}</span>
          {d.plan.week && d.plan.totalWeeks ? ` · Week ${d.plan.week} of ${d.plan.totalWeeks}` : ""}
          {d.plan.phase ? ` · ${phaseLabel(d.plan.phase)}` : ""}
        </div>
      )}

      {runs.length ? runs.map((w) => <TodayWorkoutCard key={w.id} w={w} units={units} onMove={() => setMoving(w)} />) : d.todayResults.length ? (
        <Card className="p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-success">Today · done</div>
          <h2 className="mt-1 text-xl font-extrabold tracking-tight">Nice work today</h2>
          {d.todayResults.map((r) => (
            <p key={r.id} className="mt-1 text-sm text-fg-muted">
              {r.activity_type === "running" ? "Run" : r.activity_type[0].toUpperCase() + r.activity_type.slice(1)} · {formatDistance(r.distance_km, units)}
              {r.moving_s ? ` · ${formatDuration(Number(r.moving_s))}` : ""}
            </p>
          ))}
          <p className="mt-2 text-sm text-fg-muted">Recover well — eat, hydrate and get some sleep.</p>
        </Card>
      ) : <RestCard focus={d.plan!.focus} onRecovery={() => setRecoveryOpen(true)} />}
      {extras.map((w) => (
        <Card key={w.id} className="overflow-hidden">
          <WorkoutRow w={w} units={units} href={`/run/workout/${w.id}`} />
        </Card>
      ))}

      {d.suggestions.map((s) => (
        <MatchCard key={s.activity.id} s={s} units={units} />
      ))}

      {d.needsFeedback.length > 0 && (
        <Card className="flex items-center gap-3 p-4">
          <Sparkles className="h-5 w-5 shrink-0 text-primary" />
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-semibold">How did your run feel?</div>
            <div className="text-fg-muted">
              {format(parseISO(d.needsFeedback[0].local_date), "EEE")} · {formatDistance(d.needsFeedback[0].distance_km, units)} — a few taps help Fuel Run adapt your plan.
            </div>
          </div>
          <Button size="sm" variant="secondary" onClick={() => setFeedbackFor(d.needsFeedback[0].id)}>
            Rate
          </Button>
        </Card>
      )}

      {d.recentAdjustments.map((a) => (
        <AutoAdjustmentCard key={a.id} a={a} />
      ))}

      <Card className="p-4">
        <div className="flex items-baseline justify-between">
          <h2 className="font-bold">This week</h2>
          <Link href="/run/plan" className="text-sm font-semibold text-primary dark:text-primary-bright">
            Plan
          </Link>
        </div>
        <div className="mt-2 flex items-baseline gap-1.5">
          <span className="text-2xl font-extrabold tabular">{formatDistance(d.week.completedKm, units).split(" ")[0]}</span>
          <span className="text-sm text-fg-muted">of {formatDistance(d.week.plannedKm, units)}</span>
          <span className="ml-auto text-sm text-fg-muted">
            {d.week.completedRuns}/{d.week.plannedRuns} runs
          </span>
        </div>
        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Weekly distance progress">
          <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
        </div>
        <WeekDots week={d.week} today={d.today} />
        {d.plan!.focus && <p className="mt-3 text-xs text-fg-muted">{d.plan!.focus}</p>}
      </Card>

      {d.insights.length > 0 && (
        <Card className="space-y-2 p-4">
          {d.insights.map((t) => (
            <p key={t} className="flex gap-2 text-sm">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> {t}
            </p>
          ))}
        </Card>
      )}

      {d.upcoming.length > 0 && (
        <section>
          <h2 className="mb-2 px-1 text-[13px] font-semibold uppercase tracking-wide text-fg-muted">Coming up</h2>
          <Card className="divide-y divide-line overflow-hidden">
            {d.upcoming.map((w) => (
              <WorkoutRow key={w.id} w={w} units={units} href={`/run/workout/${w.id}`} showDate right={<span className="text-xs text-fg-subtle">{headlineTarget(w, units)}</span>} />
            ))}
          </Card>
        </section>
      )}

      {d.nutrition && (
        <Link href="/" onClick={() => document.documentElement.setAttribute("data-exp", "fuel")} className="block">
          <Card className="flex items-center gap-3 p-4">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <Utensils className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold uppercase tracking-wide text-fg-muted">Today&apos;s nutrition · Fuel</div>
              <div className="text-sm">
                <span className="font-bold tabular">{d.nutrition.eaten}</span> / {Math.round(d.nutrition.target)} cal · {d.nutrition.carbs}/{Math.round(d.nutrition.carbsTarget)} g carbs
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-fg-subtle" />
          </Card>
        </Link>
      )}

      <section>
        <h2 className="mb-2 px-1 text-[13px] font-semibold uppercase tracking-wide text-fg-muted">Quick actions</h2>
        <div className="grid grid-cols-2 gap-2">
          <QuickAction href="/run/log" icon={Plus} label="Log a run" />
          <QuickAction href="/run/log?screenshot=1" icon={Camera} label="Upload screenshot" />
          <QuickAction href="/run/races?add=1" icon={Trophy} label="Add a race" />
          <QuickAction href="/run/adjust" icon={AlertTriangle} label="Something changed" />
        </div>
      </section>

      <FeedbackSheet resultId={feedbackFor} onClose={() => setFeedbackFor(null)} />
      {moving && <MoveSheet workout={moving} open={Boolean(moving)} onOpenChange={(o) => !o && setMoving(null)} today={d.today} planEnd={d.plan!.end_date} />}
      <Sheet open={recoveryOpen} onOpenChange={setRecoveryOpen} title={MOBILITY[3].title} description={`${MOBILITY[3].minutes} minutes · optional`}>
        <ol className="space-y-3 pb-2">
          {MOBILITY[3].moves.map((m, i) => (
            <li key={m.key} className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary">{i + 1}</span>
              <div>
                <div className="font-semibold">{m.name}</div>
                <div className="text-sm text-fg-muted">
                  {m.amount} · {m.cue}
                </div>
              </div>
            </li>
          ))}
        </ol>
      </Sheet>
    </>
  );
}

function TodayWorkoutCard({ w, units, onMove }: { w: RunWorkout; units: "imperial" | "metric"; onMove: () => void }) {
  const c = catOf(w.type);
  const target = headlineTarget(w, units);
  const done = w.status === "completed" || w.status === "partial";
  return (
    <Card className="overflow-hidden">
      <div className={cn("h-1.5 w-full", c.bg)} aria-hidden />
      <div className="p-4">
        <div className="flex items-start gap-3">
          <WorkoutIcon type={w.type} size="lg" />
          <div className="min-w-0 flex-1">
            <div className={cn("text-xs font-semibold uppercase tracking-wide", c.color)}>Today · {c.label}</div>
            <h2 className="text-xl font-extrabold leading-tight tracking-tight">{w.title}</h2>
            <div className="mt-0.5 text-sm text-fg-muted">{workoutSummary(w, units)}</div>
          </div>
          <StatusChip status={w.status} suspended={w.suspended} />
        </div>
        {w.suspended ? (
          <p className="mt-3 rounded-2xl bg-warning/10 p-3 text-sm text-warning">This session is paused after you reported pain. Rest or run very easily only if it feels fine — you can restore it from the workout page.</p>
        ) : (
          <>
            {target && (
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-lg font-bold tabular">{target}</span>
                {"effortLed" in w.targets && w.targets.effortLed && <span className="text-xs text-fg-subtle">estimate — run by effort</span>}
              </div>
            )}
            {w.kind === "run" && <StructureBar structure={w.structure} className="mt-3" />}
            {w.purpose && <p className="mt-3 text-sm text-fg-muted">{w.purpose}</p>}
          </>
        )}
        {done && w.result && (
          <div className="mt-3 rounded-2xl bg-success/10 p-3 text-sm">
            <span className="font-semibold text-success">Logged: </span>
            {formatDistance(w.result.distance_km, units)}
            {w.result.moving_s ? ` · ${formatDuration(w.result.moving_s)}` : ""}
            {w.result.avg_pace_s_per_km ? ` · ${formatPace(Number(w.result.avg_pace_s_per_km), units)}` : ""}
          </div>
        )}
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Link href={`/run/workout/${w.id}`} className="inline-flex h-11 items-center justify-center rounded-2xl bg-muted text-[15px] font-semibold">
            View workout
          </Link>
          {done ? (
            <button onClick={onMove} disabled className="h-11 rounded-2xl bg-muted text-[15px] font-semibold opacity-50">
              Completed
            </button>
          ) : (
            <Link href={`/run/log?workout=${w.id}`} onClick={() => haptic()} className="inline-flex h-11 items-center justify-center rounded-2xl bg-primary text-[15px] font-semibold text-on-primary shadow-sm">
              Log results
            </Link>
          )}
        </div>
        {!done && w.status === "scheduled" && (
          <button onClick={onMove} className="mt-2 w-full py-1 text-center text-sm font-semibold text-fg-muted">
            Reschedule
          </button>
        )}
      </div>
    </Card>
  );
}

function RestCard({ focus, onRecovery }: { focus: string | null; onRecovery: () => void }) {
  return (
    <Card className="overflow-hidden">
      <div className="h-1.5 w-full bg-wk-rest" aria-hidden />
      <div className="p-4">
        <div className="flex items-center gap-3">
          <WorkoutIcon type="rest" size="lg" />
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-wk-rest">Today</div>
            <h2 className="text-xl font-extrabold tracking-tight">Rest day</h2>
          </div>
        </div>
        <p className="mt-3 text-sm text-fg-muted">Recovery is when your body adapts to training — rest days make the hard days count. Gentle walking or mobility is fine; skipping today&apos;s run isn&apos;t a miss.</p>
        {focus && <p className="mt-2 text-xs text-fg-subtle">{focus}</p>}
        <Button variant="secondary" className="mt-3 w-full" onClick={onRecovery}>
          Optional 12-minute recovery flow
        </Button>
      </div>
    </Card>
  );
}

function WeekDots({ week, today }: { week: TodayResponse["week"]; today: string }) {
  const days = Array.from({ length: 7 }, (_, i) => format(new Date(parseISO(week.start).getTime() + i * 86_400_000), "yyyy-MM-dd"));
  return (
    <div className="mt-3 grid grid-cols-7 gap-1">
      {days.map((day) => {
        const ws = week.days.filter((x) => x.date === day && (x.kind === "run" || x.kind === "race"));
        const w = ws[0];
        const done = w && (w.status === "completed" || w.status === "partial");
        return (
          <div key={day} className="flex flex-col items-center gap-1">
            <span className={cn("text-[11px] font-semibold", day === today ? "text-primary" : "text-fg-subtle")}>{format(parseISO(day), "EEEEE")}</span>
            <span className={cn("flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold", w ? (done ? cn(catOf(w.type).bg, "text-white") : cn("border-2", catOf(w.type).color, "border-current")) : "bg-muted text-fg-subtle", day === today && "ring-2 ring-primary/40 ring-offset-1 ring-offset-card")} aria-label={`${format(parseISO(day), "EEEE")}: ${w ? `${catOf(w.type).label}${done ? ", done" : ""}` : "rest"}`}>
              {w ? (done ? "✓" : "") : "·"}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function ProposalCard({ p }: { p: Adjustment }) {
  const refresh = useRefreshRun();
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (action: "approve" | "decline") => {
    setBusy(action);
    try {
      await api(`/api/run/adjustments/${p.id}`, { method: "POST", json: { action } });
      toast.success(action === "approve" ? "Plan updated — you can undo it in Plan changes" : "Keeping your current plan");
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(null);
  };
  const safety = p.classification === "safety";
  return (
    <Card className={cn("p-4", safety ? "border-danger/30 bg-danger/5" : "border-primary/30 bg-primary-soft/40")}>
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-primary dark:text-primary-bright">
        {safety ? <ShieldAlert className="h-4 w-4 text-danger" /> : <Sparkles className="h-4 w-4" />} Suggested change
      </div>
      <h3 className="mt-1 font-bold">{p.title}</h3>
      <p className="mt-1 text-sm text-fg-muted">{p.reason}</p>
      {p.effect && <p className="mt-2 text-sm font-medium">{p.effect}</p>}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => act("decline")} loading={busy === "decline"} disabled={Boolean(busy)}>
          Keep current plan
        </Button>
        <Button onClick={() => act("approve")} loading={busy === "approve"} disabled={Boolean(busy)}>
          Approve
        </Button>
      </div>
    </Card>
  );
}

function AutoAdjustmentCard({ a }: { a: Adjustment }) {
  const refresh = useRefreshRun();
  const [busy, setBusy] = useState(false);
  const undo = async () => {
    setBusy(true);
    try {
      await api(`/api/run/adjustments/${a.id}`, { method: "POST", json: { action: "undo" } });
      toast.success("Change undone");
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };
  return (
    <Card className="flex items-start gap-3 p-4">
      <Info className={cn("mt-0.5 h-5 w-5 shrink-0", a.classification === "safety" ? "text-danger" : "text-primary")} />
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-semibold">{a.title}</div>
        <div className="text-fg-muted">{a.reason}</div>
      </div>
      {a.rule !== "pause" && a.rule !== "resume" && (
        <Button size="sm" variant="ghost" onClick={undo} loading={busy} aria-label={`Undo: ${a.title}`}>
          <Undo2 className="h-4 w-4" /> Undo
        </Button>
      )}
    </Card>
  );
}

function MatchCard({ s, units }: { s: TodayResponse["suggestions"][number]; units: "imperial" | "metric" }) {
  const refresh = useRefreshRun();
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (action: "link" | "unplanned" | "ignore") => {
    setBusy(action);
    try {
      await api("/api/run/match", { method: "POST", json: { activity_id: s.activity.id, workout_id: s.workout.id, action } });
      toast.success(action === "link" ? "Linked to your workout" : action === "unplanned" ? "Saved as an unplanned run" : "Ignored");
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(null);
  };
  const src = { garmin: "Garmin", apple_health: "Apple Health", strava: "Strava" }[s.activity.source] ?? s.activity.source;
  return (
    <Card className="p-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-fg-muted">Synced from {src}</div>
      <p className="mt-1 text-sm">
        Was your {formatDistance(s.activity.distance_km, units)} run on {format(parseISO(s.activity.local_date), "EEE, MMM d")} your <span className="font-semibold">{s.workout.title}</span>?
      </p>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Button size="sm" onClick={() => act("link")} loading={busy === "link"} disabled={Boolean(busy)}>
          Yes, link it
        </Button>
        <Button size="sm" variant="secondary" onClick={() => act("unplanned")} loading={busy === "unplanned"} disabled={Boolean(busy)}>
          Extra run
        </Button>
        <Button size="sm" variant="ghost" onClick={() => act("ignore")} loading={busy === "ignore"} disabled={Boolean(busy)}>
          Ignore
        </Button>
      </div>
    </Card>
  );
}

function QuickAction({ href, icon: Icon, label }: { href: string; icon: typeof Plus; label: string }) {
  return (
    <Link href={href} className="flex min-h-14 items-center gap-2.5 rounded-2xl border border-line bg-card px-3.5 text-sm font-semibold shadow-[var(--shadow)] transition active:scale-[0.98]">
      <Icon className="h-5 w-5 text-primary" />
      {label}
    </Link>
  );
}

function TodaySkeleton() {
  return (
    <>
      <Skeleton className="h-28 rounded-[var(--radius-card)]" />
      <Skeleton className="h-56 rounded-[var(--radius-card)]" />
      <Skeleton className="h-32 rounded-[var(--radius-card)]" />
    </>
  );
}
