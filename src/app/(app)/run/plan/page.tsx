"use client";
import { useQuery } from "@tanstack/react-query";
import { addDays, addMonths, endOfMonth, format, parseISO, startOfMonth, startOfWeek } from "date-fns";
import { CalendarRange, ChevronLeft, ChevronRight, Download, History, LifeBuoy, MoreHorizontal, Printer, Sparkles, Trophy } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { RunHeader } from "@/components/run/header";
import { MoveSheet } from "@/components/run/move-sheet";
import { catOf, phaseLabel, RunEmpty, WorkoutIcon, WorkoutRow } from "@/components/run/ui";
import { Button, Card, cn, Segmented, Skeleton, Tag } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { useUnits, type RunWorkout } from "@/lib/client/run";
import { formatDistance, formatDuration } from "@/lib/run/units";

interface PlanResponse {
  today: string;
  plan: null | { id: string; title: string; status: string; goal_type: string; start_date: string; end_date: string; current_version: number; explanation: string | null; summary: { peakKm: number; peakLongKm: number; runsPerWeek: number; notes: string[] } };
  race: null | { id: string; name: string; race_date: string; target_time_s: number | null };
  weeks: Array<{ id: string; week_number: number; start_date: string; phase: string; planned_km: number; completed_km: number; is_cutback: boolean; focus: string | null }>;
  workouts: RunWorkout[];
  races: Array<{ id: string; name: string; race_date: string; priority: string }>;
  history: Array<{ id: string; title: string; status: string; start_date: string; end_date: string }>;
}

const iso = (d: Date) => format(d, "yyyy-MM-dd");
const monday = (d: string) => iso(startOfWeek(parseISO(d), { weekStartsOn: 1 }));

export default function PlanPage() {
  const units = useUnits();
  const router = useRouter();
  const [view, setView] = useState<"week" | "month" | "overview">("week");
  const [weekStart, setWeekStart] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [moving, setMoving] = useState<RunWorkout | null>(null);

  // Bounded window: the visible week ±, or the visible month.
  const range = useMemo(() => {
    if (view === "month" && month) {
      const m = parseISO(month);
      return { from: monday(iso(startOfMonth(m))), to: iso(addDays(endOfMonth(m), 7)) };
    }
    if (weekStart) return { from: iso(addDays(parseISO(weekStart), -7)), to: iso(addDays(parseISO(weekStart), 13)) };
    return null;
  }, [view, month, weekStart]);
  const q = useQuery({ queryKey: ["run", "plan", range?.from ?? "init", range?.to ?? ""], queryFn: () => api<PlanResponse>(`/api/run/plan${range ? `?from=${range.from}&to=${range.to}` : ""}`), placeholderData: (p) => p, staleTime: 20_000 });
  const d = q.data;
  const today = d?.today ?? iso(new Date());
  const ws = weekStart ?? monday(today);
  const mo = month ?? iso(startOfMonth(parseISO(today)));

  if (q.isLoading) return <Shell><Skeleton className="h-96 rounded-[var(--radius-card)]" /></Shell>;
  if (q.isError) return <Shell><Card className="p-6 text-center text-sm text-fg-muted">{errorMessage(q.error)}<button className="mt-2 block w-full font-semibold text-primary" onClick={() => q.refetch()}>Try again</button></Card></Shell>;
  if (!d?.plan)
    return (
      <Shell>
        <Card>
          <RunEmpty icon={CalendarRange} title="No active plan" body="Create a plan to see your training calendar." action={<Button onClick={() => router.push("/run/onboarding?new=1")}>Create a plan</Button>} />
        </Card>
      </Shell>
    );
  const plan = d.plan;
  const byDate = new Map<string, RunWorkout[]>();
  for (const w of d.workouts) if (w.status !== "cancelled") byDate.set(w.scheduled_date, [...(byDate.get(w.scheduled_date) ?? []), w]);

  return (
    <Shell title={plan.title}>
      {plan.status === "paused" && (
        <Card className="flex items-center gap-2 border-warning/30 bg-warning/5 p-3 text-sm">
          <LifeBuoy className="h-4 w-4 text-warning" /> Plan paused — future sessions are on hold until you resume.
        </Card>
      )}
      <Segmented value={view} onChange={setView} options={[{ value: "week", label: "Week" }, { value: "month", label: "Month" }, { value: "overview", label: "Overview" }]} />

      {view === "week" && <WeekView d={d} ws={ws} today={today} byDate={byDate} units={units} onWeek={setWeekStart} onMove={setMoving} />}
      {view === "month" && <MonthView d={d} month={mo} today={today} byDate={byDate} units={units} onMonth={setMonth} selected={selected ?? today} onSelect={setSelected} />}
      {view === "overview" && <Overview d={d} today={today} units={units} />}

      {moving && <MoveSheet workout={moving} open onOpenChange={(o) => !o && setMoving(null)} today={today} planEnd={plan.end_date} />}
    </Shell>
  );
}

function Shell({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <div className="mx-auto max-w-xl">
      <RunHeader
        subtitle={title ?? "Plan"}
        right={
          <Link href="/run/history" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-muted" aria-label="Plan changes history">
            <History className="h-5 w-5" />
          </Link>
        }
      />
      <div className="space-y-3 px-4 pt-1">{children}</div>
    </div>
  );
}

function WeekView({ d, ws, today, byDate, units, onWeek, onMove }: { d: PlanResponse; ws: string; today: string; byDate: Map<string, RunWorkout[]>; units: "imperial" | "metric"; onWeek: (w: string) => void; onMove: (w: RunWorkout) => void }) {
  const week = d.weeks.find((w) => w.start_date === ws);
  const days = Array.from({ length: 7 }, (_, i) => iso(addDays(parseISO(ws), i)));
  const firstWeek = monday(d.plan!.start_date);
  const lastWeek = monday(d.plan!.end_date);
  const runs = days.flatMap((day) => byDate.get(day) ?? []).filter((w) => w.kind === "run" || w.kind === "race");
  const plannedKm = runs.reduce((s, w) => s + (w.planned_distance_km ?? 0), 0);
  return (
    <>
      <div className="flex items-center gap-2">
        <button className="flex h-10 w-10 items-center justify-center rounded-full bg-card shadow-[var(--shadow)] disabled:opacity-40" disabled={ws <= firstWeek} onClick={() => onWeek(iso(addDays(parseISO(ws), -7)))} aria-label="Previous week">
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <div className="font-bold">{week ? `Week ${week.week_number} of ${d.weeks.length}` : "Outside plan"}</div>
          <div className="text-xs text-fg-muted">
            {format(parseISO(ws), "MMM d")} – {format(addDays(parseISO(ws), 6), "MMM d")}
            {week ? ` · ${phaseLabel(week.phase)}` : ""}
          </div>
        </div>
        <button className="flex h-10 w-10 items-center justify-center rounded-full bg-card shadow-[var(--shadow)] disabled:opacity-40" disabled={ws >= lastWeek} onClick={() => onWeek(iso(addDays(parseISO(ws), 7)))} aria-label="Next week">
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>
      {ws !== monday(today) && (
        <button className="w-full rounded-2xl bg-primary-soft py-2 text-sm font-semibold text-primary dark:text-primary-bright" onClick={() => onWeek(monday(today))}>
          Back to this week
        </button>
      )}
      {week && (
        <Card className="p-4">
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-extrabold tabular">{formatDistance(week.completed_km, units).split(" ")[0]}</span>
            <span className="text-sm text-fg-muted">of {formatDistance(plannedKm, units)} planned</span>
            {week.is_cutback && <Tag tone="primary" className="ml-auto">Recovery week</Tag>}
          </div>
          {week.focus && <p className="mt-1 text-sm text-fg-muted">{week.focus}</p>}
          {ws > monday(today) && <p className="mt-1 text-xs text-fg-subtle">Future weeks may change as your plan adapts.</p>}
        </Card>
      )}
      <Card className="divide-y divide-line overflow-hidden">
        {days.map((day) => {
          const list = byDate.get(day) ?? [];
          const isToday = day === today;
          return (
            <div key={day} className={cn(isToday && "bg-primary-soft/30")}>
              <div className="flex items-center gap-2 px-4 pt-2.5 text-xs font-semibold uppercase tracking-wide">
                <span className={isToday ? "text-primary" : "text-fg-subtle"}>{format(parseISO(day), "EEE d")}</span>
                {isToday && <span className="rounded-full bg-primary px-1.5 py-px text-[10px] text-on-primary">Today</span>}
              </div>
              {list.length ? (
                list.map((w) => (
                  <div key={w.id} className="flex items-center">
                    <div className="min-w-0 flex-1">
                      <WorkoutRow w={w} units={units} href={`/run/workout/${w.id}`} />
                    </div>
                    {w.status === "scheduled" && day >= today && (
                      <button onClick={() => onMove(w)} className="mr-2 flex h-10 w-10 items-center justify-center rounded-full text-fg-subtle hover:bg-muted" aria-label={`Move ${w.title}`}>
                        <MoreHorizontal className="h-5 w-5" />
                      </button>
                    )}
                  </div>
                ))
              ) : day < d.plan!.start_date || day > d.plan!.end_date ? (
                <div className="px-4 py-3 text-sm text-fg-subtle">{day < d.plan!.start_date ? "Before your plan starts" : "After your plan ends"}</div>
              ) : (
                <div className="flex items-center gap-3 px-4 py-3 text-sm text-fg-muted">
                  <WorkoutIcon type="rest" size="sm" /> Rest
                </div>
              )}
            </div>
          );
        })}
      </Card>
    </>
  );
}

function MonthView({ d, month, today, byDate, units, onMonth, selected, onSelect }: { d: PlanResponse; month: string; today: string; byDate: Map<string, RunWorkout[]>; units: "imperial" | "metric"; onMonth: (m: string) => void; selected: string; onSelect: (s: string) => void }) {
  const m = parseISO(month);
  const start = startOfWeek(startOfMonth(m), { weekStartsOn: 1 });
  const cells = Array.from({ length: 42 }, (_, i) => iso(addDays(start, i))).filter((c, i) => i < 35 || c <= iso(endOfMonth(m)) || i % 7 !== 0);
  const rows = Math.ceil(cells.length / 7);
  const list = byDate.get(selected) ?? [];
  return (
    <>
      <div className="flex items-center gap-2">
        <button className="flex h-10 w-10 items-center justify-center rounded-full bg-card shadow-[var(--shadow)]" onClick={() => onMonth(iso(addMonths(m, -1)))} aria-label="Previous month">
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div className="flex-1 text-center font-bold">{format(m, "MMMM yyyy")}</div>
        <button className="flex h-10 w-10 items-center justify-center rounded-full bg-card shadow-[var(--shadow)]" onClick={() => onMonth(iso(addMonths(m, 1)))} aria-label="Next month">
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>
      <Card className="p-2">
        <div className="grid grid-cols-7 text-center text-[11px] font-semibold text-fg-subtle">
          {["M", "T", "W", "T", "F", "S", "S"].map((x, i) => (
            <span key={i} className="py-1">
              {x}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-0.5">
          {cells.slice(0, rows * 7).map((c) => {
            const ws = (byDate.get(c) ?? []).filter((w) => w.kind !== "mobility");
            const inMonth = c.slice(0, 7) === month.slice(0, 7);
            const race = d.races.find((r) => r.race_date === c);
            return (
              <button key={c} onClick={() => onSelect(c)} className={cn("flex min-h-12 flex-col items-center gap-0.5 rounded-xl py-1 text-sm", !inMonth && "opacity-35", c === selected && "bg-primary-soft", c === today && "font-extrabold text-primary")} aria-label={`${format(parseISO(c), "EEEE MMMM d")}: ${ws.map((w) => w.title).join(", ") || "rest"}`} aria-pressed={c === selected}>
                <span>{parseISO(c).getDate()}</span>
                <span className="flex gap-0.5">
                  {race ? <Trophy className="h-3 w-3 text-wk-race" /> : ws.slice(0, 3).map((w) => <span key={w.id} className={cn("h-1.5 w-1.5 rounded-full", catOf(w.type).bg, (w.status === "skipped" || w.status === "missed") && "opacity-30")} />)}
                </span>
              </button>
            );
          })}
        </div>
      </Card>
      <div className="px-1 text-sm font-semibold">{format(parseISO(selected), "EEEE, MMMM d")}</div>
      <Card className="divide-y divide-line overflow-hidden">
        {list.length ? list.map((w) => <WorkoutRow key={w.id} w={w} units={units} href={`/run/workout/${w.id}`} />) : <div className="flex items-center gap-3 px-4 py-3 text-sm text-fg-muted"><WorkoutIcon type="rest" size="sm" /> Rest day</div>}
      </Card>
      <Legend />
    </>
  );
}

function Legend() {
  const items = ["easy", "recovery", "long", "tempo", "intervals", "race_pace", "strength", "race"];
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 px-1 text-xs text-fg-muted">
      {items.map((t) => {
        const c = catOf(t === "intervals" ? "intervals" : t === "race_pace" ? "race_pace" : t);
        return (
          <span key={t} className="flex items-center gap-1">
            <span className={cn("h-2 w-2 rounded-full", c.bg)} /> {c.label}
          </span>
        );
      })}
    </div>
  );
}

function Overview({ d, today, units }: { d: PlanResponse; today: string; units: "imperial" | "metric" }) {
  const plan = d.plan!;
  const [explanation, setExplanation] = useState(plan.explanation);
  const [busy, setBusy] = useState(false);
  const max = Math.max(1, ...d.weeks.map((w) => Math.max(w.planned_km, w.completed_km)));
  const thisWeek = monday(today);
  const explain = async () => {
    setBusy(true);
    try {
      const r = await api<{ explanation: string; note?: string }>("/api/run/plan", { method: "POST", json: { action: "explain" } });
      setExplanation(r.explanation);
      if (r.note) toast(r.note);
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };
  const phases = d.weeks.reduce<Array<{ phase: string; from: number; to: number }>>((acc, w) => {
    const last = acc[acc.length - 1];
    if (last && last.phase === w.phase) last.to = w.week_number;
    else acc.push({ phase: w.phase, from: w.week_number, to: w.week_number });
    return acc;
  }, []);
  return (
    <>
      <Card className="p-4">
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <div className="text-xs text-fg-muted">Dates</div>
            <div className="font-semibold">
              {format(parseISO(plan.start_date), "MMM d")} – {format(parseISO(plan.end_date), "MMM d, yyyy")}
            </div>
          </div>
          <div>
            <div className="text-xs text-fg-muted">Length</div>
            <div className="font-semibold">{d.weeks.length} weeks</div>
          </div>
          <div>
            <div className="text-xs text-fg-muted">Peak week</div>
            <div className="font-semibold">{formatDistance(plan.summary.peakKm, units)}</div>
          </div>
          <div>
            <div className="text-xs text-fg-muted">Longest run</div>
            <div className="font-semibold">{formatDistance(plan.summary.peakLongKm, units)}</div>
          </div>
          {d.race && (
            <div className="col-span-2">
              <div className="text-xs text-fg-muted">Race</div>
              <Link href={`/run/races/${d.race.id}`} className="font-semibold text-primary">
                {d.race.name} · {format(parseISO(d.race.race_date), "MMM d, yyyy")}
                {d.race.target_time_s ? ` · target ${formatDuration(Number(d.race.target_time_s))}` : ""}
              </Link>
            </div>
          )}
        </div>
        <div className="mt-3 text-xs text-fg-subtle">Plan version {plan.current_version}</div>
      </Card>

      <Card className="p-4">
        <h2 className="font-bold">Phases</h2>
        <div className="mt-2 space-y-1.5">
          {phases.map((p) => (
            <div key={p.from} className="flex items-center gap-2 text-sm">
              <span className={cn("h-2.5 w-2.5 rounded-full", p.phase === "base" ? "bg-wk-easy" : p.phase === "build" ? "bg-wk-long" : p.phase === "taper" ? "bg-wk-recovery" : p.phase === "race" ? "bg-wk-race" : "bg-wk-tempo")} />
              <span className="font-medium">{phaseLabel(p.phase)}</span>
              <span className="ml-auto text-fg-muted">{p.from === p.to ? `Week ${p.from}` : `Weeks ${p.from}–${p.to}`}</span>
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-4">
        <h2 className="font-bold">Weekly distance</h2>
        <div className="mt-1 flex gap-3 text-xs text-fg-muted">
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-primary" /> Completed</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm border border-primary" /> Planned</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-primary/25" /> Future (provisional)</span>
        </div>
        <div className="mt-3 flex h-36 items-end gap-[3px]" role="img" aria-label={`Weekly distance for ${d.weeks.length} weeks; peak ${formatDistance(plan.summary.peakKm, units)}`}>
          {d.weeks.map((w) => {
            const past = w.start_date < thisWeek;
            const current = w.start_date === thisWeek;
            return (
              <div key={w.id} className="relative flex h-full flex-1 flex-col justify-end" title={`Week ${w.week_number}: ${formatDistance(w.completed_km, units)} of ${formatDistance(w.planned_km, units)}`}>
                <div className={cn("w-full rounded-t-[3px]", past || current ? "border border-primary/60" : "bg-primary/25", current && "ring-1 ring-primary")} style={{ height: `${(w.planned_km / max) * 100}%` }} />
                {(past || current) && w.completed_km > 0 && <div className="absolute bottom-0 w-full rounded-t-[3px] bg-primary" style={{ height: `${(Math.min(w.completed_km, max) / max) * 100}%` }} />}
              </div>
            );
          })}
        </div>
        <div className="mt-1 flex justify-between text-[10px] text-fg-subtle">
          <span>Wk 1</span>
          <span>Wk {d.weeks.length}</span>
        </div>
      </Card>

      <Card className="p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">About this plan</h2>
          <Button size="sm" variant="ghost" onClick={explain} loading={busy}>
            <Sparkles className="h-4 w-4" /> {explanation ? "Refresh" : "Explain"}
          </Button>
        </div>
        {explanation ? <p className="mt-2 text-sm text-fg-muted">{explanation}</p> : <p className="mt-2 text-sm text-fg-subtle">Get a short explanation of how your plan is structured.</p>}
        {plan.summary.notes.map((n) => (
          <p key={n} className="mt-2 text-xs text-fg-muted">• {n}</p>
        ))}
      </Card>

      <div className="grid grid-cols-2 gap-2">
        <Link href="/run/plan/print" className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-line bg-card text-sm font-semibold">
          <Printer className="h-4 w-4" /> PDF / Print
        </Link>
        <a href="/api/run/export?format=ics" className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-line bg-card text-sm font-semibold">
          <Download className="h-4 w-4" /> Calendar
        </a>
        <a href="/api/run/export?format=csv" className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-line bg-card text-sm font-semibold">
          <Download className="h-4 w-4" /> CSV
        </a>
        <Link href="/run/adjust" className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-line bg-card text-sm font-semibold">
          <LifeBuoy className="h-4 w-4" /> Something changed
        </Link>
      </div>
    </>
  );
}
