"use client";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Download, Printer } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { headlineTarget, RunEmpty, workoutSummary } from "@/components/run/ui";
import { Button, Skeleton } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { useUnits, type RunWorkout } from "@/lib/client/run";
import { addDaysIso } from "@/lib/dates";
import { distanceLabel, GOAL_INFO, type GoalType } from "@/lib/run/catalog";
import { ZONE_LABEL } from "@/lib/run/performance";
import { formatDistance, formatDuration, formatRepDistance, type Units } from "@/lib/run/units";
import { typeLabel, type Segment, type Step } from "@/lib/run/workout-model";

interface PlanRow {
  id: string;
  title: string;
  goal_type: string;
  start_date: string;
  end_date: string;
  status: string;
  current_version: number;
}
interface WeekRow {
  id: string;
  week_number: number;
  start_date: string;
  phase: string | null;
  planned_km: number;
  focus: string | null;
  is_cutback: boolean;
}
interface PlanResponse {
  today: string;
  plan: PlanRow | null;
  race: { name: string; race_date: string; distance_km: number; distance_key: string | null } | null;
  weeks?: WeekRow[];
  workouts?: RunWorkout[];
}

const CHUNK_DAYS = 120;
const fmt = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(iso + "T12:00:00").toLocaleDateString("en-US", opts);
const PHASE_LABEL: Record<string, string> = { base: "Base", build: "Build", peak: "Peak", taper: "Taper", race: "Race week", recovery: "Recovery" };

function amount(s: Step, units: Units): string {
  if (s.distance_m) return s.distance_m < 1600 || (units === "metric" && s.distance_m < 2000) ? formatRepDistance(s.distance_m, units) : formatDistance(s.distance_m / 1000, units);
  if (s.duration_s) return s.duration_s >= 60 && s.duration_s % 60 === 0 ? `${s.duration_s / 60} min` : s.duration_s < 60 ? `${s.duration_s} s` : formatDuration(s.duration_s);
  return "";
}

/** One-line main-set summary, e.g. "6 × 800 m @ interval pace". */
function mainSet(structure: Segment[] | null | undefined, units: Units): string {
  if (!structure?.length) return "";
  const parts: string[] = [];
  for (const seg of structure) {
    if (seg.kind === "repeat") {
      const work = seg.steps.find((s) => s.kind === "work") ?? seg.steps[0];
      if (!work) continue;
      const rec = seg.steps.find((s) => s !== work && (s.kind === "recovery" || s.kind === "walk"));
      parts.push(`${seg.times} × ${amount(work, units)} @ ${ZONE_LABEL[work.zone]?.toLowerCase() ?? work.zone}${rec ? ` (${amount(rec, units)} ${rec.kind === "walk" || rec.zone === "walk" ? "walk" : "recovery"})` : ""}`);
    } else if (seg.kind === "work" || seg.kind === "run") {
      if (seg.zone === "easy" || seg.zone === "recovery" || seg.zone === "long") continue;
      parts.push(`${amount(seg, units)} @ ${ZONE_LABEL[seg.zone]?.toLowerCase() ?? seg.zone}`);
    }
  }
  return parts.slice(0, 3).join(" + ");
}

async function loadAll(): Promise<PlanResponse & { all: RunWorkout[] }> {
  const base = await api<PlanResponse>("/api/run/plan");
  if (!base.plan) return { ...base, all: [] };
  const ranges: Array<[string, string]> = [];
  let from = base.plan.start_date;
  while (from <= base.plan.end_date) {
    const end = addDaysIso(from, CHUNK_DAYS - 1);
    const to = end > base.plan.end_date ? base.plan.end_date : end;
    ranges.push([from, to]);
    from = addDaysIso(to, 1);
  }
  const chunks = await Promise.all(ranges.map(([f, t]) => api<PlanResponse>(`/api/run/plan?plan=${base.plan!.id}&from=${f}&to=${t}`)));
  const seen = new Set<string>();
  const all: RunWorkout[] = [];
  for (const c of chunks)
    for (const w of c.workouts ?? []) {
      if (seen.has(w.id)) continue;
      seen.add(w.id);
      all.push(w);
    }
  all.sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date));
  return { ...base, all };
}

export default function PrintPlanPage() {
  const units = useUnits();
  const q = useQuery({ queryKey: ["run", "plan", "print"], queryFn: loadAll, staleTime: 60_000 });
  const d = q.data;

  const toolbar = (
    <div className="no-print sticky top-0 z-10 border-b border-line bg-bg/95 backdrop-blur">
      <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2 px-4 py-3">
        <Link href="/run/plan" className="-ml-2 flex h-10 items-center gap-1 rounded-full px-2 text-sm font-semibold hover:bg-muted">
          <ChevronLeft className="h-5 w-5" /> Back
        </Link>
        <div className="flex-1" />
        {d?.plan && (
          <>
            <a href="/api/run/export?format=csv" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-sm font-semibold hover:bg-muted">
              <Download className="h-4 w-4" /> CSV
            </a>
            <a href="/api/run/export?format=ics" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-sm font-semibold hover:bg-muted">
              <Download className="h-4 w-4" /> Calendar (.ics)
            </a>
            <Button size="sm" onClick={() => window.print()}>
              <Printer className="h-4 w-4" /> Print / Save as PDF
            </Button>
          </>
        )}
      </div>
    </div>
  );

  if (q.isLoading) {
    return (
      <div className="min-h-dvh bg-bg">
        {toolbar}
        <div className="mx-auto max-w-3xl space-y-3 px-4 py-6">
          <Skeleton className="h-16 w-64" />
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      </div>
    );
  }
  if (q.isError || !d) {
    return (
      <div className="min-h-dvh bg-bg">
        {toolbar}
        <div className="mx-auto max-w-3xl px-4 py-10 text-center">
          <p className="text-sm text-fg-muted">{errorMessage(q.error)}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => q.refetch()}>
            Try again
          </Button>
        </div>
      </div>
    );
  }
  if (!d.plan) {
    return (
      <div className="min-h-dvh bg-bg">
        {toolbar}
        <RunEmpty title="No training plan to print" body="Build a plan first, then come back here to print it or save it as a PDF." action={<Link href="/run/onboarding?new=1" className="inline-flex h-11 items-center rounded-2xl bg-primary px-4 text-[15px] font-semibold text-on-primary">Build a plan</Link>} />
      </div>
    );
  }

  const plan = d.plan;
  const weeks = [...(d.weeks ?? [])].sort((a, b) => a.week_number - b.week_number);
  const byWeek = new Map<string, RunWorkout[]>();
  for (const w of weeks) byWeek.set(w.id, []);
  const orphans: RunWorkout[] = [];
  for (const w of d.all) {
    if (w.status === "cancelled") continue;
    const wk = [...weeks].reverse().find((x) => x.start_date <= w.scheduled_date);
    if (wk && w.scheduled_date <= addDaysIso(wk.start_date, 6)) byWeek.get(wk.id)!.push(w);
    else orphans.push(w);
  }
  const goal = GOAL_INFO[plan.goal_type as GoalType]?.label ?? plan.goal_type;
  const generated = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

  const table = (rows: RunWorkout[]) => (
    <table className="w-full border-collapse text-[12px] leading-snug">
      <thead>
        <tr className="border-b border-black/30 text-left text-[10px] uppercase tracking-wide text-black/60">
          <th className="w-[72px] py-1 pr-2 font-semibold">Day</th>
          <th className="py-1 pr-2 font-semibold">Workout</th>
          <th className="w-[110px] py-1 pr-2 font-semibold">Distance / time</th>
          <th className="w-[100px] py-1 pr-2 font-semibold">Target</th>
          <th className="py-1 font-semibold">Main set</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((w) => (
          <tr key={w.id} className="border-b border-black/10 align-top" style={{ pageBreakInside: "avoid" }}>
            <td className="py-1.5 pr-2 whitespace-nowrap">{fmt(w.scheduled_date, { weekday: "short", month: "short", day: "numeric" })}</td>
            <td className="py-1.5 pr-2">
              <span className="font-semibold">{w.title}</span>
              <span className="block text-[10px] text-black/60">
                {typeLabel(w.type)}
                {w.is_key ? " · key session" : ""}
                {w.status !== "scheduled" ? ` · ${w.status}` : ""}
              </span>
            </td>
            <td className="py-1.5 pr-2">{workoutSummary(w, units) || "—"}</td>
            <td className="py-1.5 pr-2 whitespace-nowrap">{headlineTarget(w, units) ?? "—"}</td>
            <td className="py-1.5">{mainSet(w.structure, units) || "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div className="min-h-dvh bg-bg print:bg-white">
      {toolbar}
      <article className="mx-auto my-4 max-w-3xl bg-white px-6 py-8 text-black shadow-sm print:my-0 print:max-w-none print:p-0 print:shadow-none sm:rounded-2xl">
        <header className="mb-6 border-b-2 border-black pb-4">
          <Image src="/icons/run-logo-horizontal-web.png" alt="Fuel Run" width={180} height={60} priority style={{ height: "auto" }} />
          <h1 className="mt-4 text-2xl font-bold">{plan.title}</h1>
          <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-0.5 text-[13px] sm:grid-cols-2">
            <div>
              <dt className="inline text-black/60">Goal: </dt>
              <dd className="inline">{goal}</dd>
            </div>
            {d.race && (
              <div>
                <dt className="inline text-black/60">Race: </dt>
                <dd className="inline">
                  {d.race.name} · {distanceLabel(Number(d.race.distance_km), d.race.distance_key)} · {fmt(d.race.race_date, { month: "long", day: "numeric", year: "numeric" })}
                </dd>
              </div>
            )}
            <div>
              <dt className="inline text-black/60">Plan dates: </dt>
              <dd className="inline">
                {fmt(plan.start_date, { month: "short", day: "numeric", year: "numeric" })} – {fmt(plan.end_date, { month: "short", day: "numeric", year: "numeric" })}
              </dd>
            </div>
            <div>
              <dt className="inline text-black/60">Generated: </dt>
              <dd className="inline">
                {generated} · plan version {plan.current_version}
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-[12px] text-black/70">Future workouts may change as Fuel Run adapts your plan to your training, recovery and schedule. Check the app for the latest version before each session.</p>
        </header>

        {weeks.length === 0 && d.all.length === 0 ? (
          <p className="text-sm text-black/70">This plan doesn&apos;t have any scheduled workouts yet.</p>
        ) : (
          <div className="space-y-6">
            {weeks.map((wk) => {
              const rows = byWeek.get(wk.id) ?? [];
              return (
                <section key={wk.id} style={{ pageBreakInside: "avoid", breakInside: "avoid" }}>
                  <div className="mb-1 flex flex-wrap items-baseline gap-x-3 border-b border-black/40 pb-1">
                    <h2 className="text-[15px] font-bold">Week {wk.week_number}</h2>
                    <span className="text-[12px] text-black/70">
                      {fmt(wk.start_date, { month: "short", day: "numeric" })} – {fmt(addDaysIso(wk.start_date, 6), { month: "short", day: "numeric" })}
                    </span>
                    {wk.phase && <span className="text-[12px] text-black/70">{PHASE_LABEL[wk.phase] ?? wk.phase}{wk.is_cutback ? " · lighter week" : ""}</span>}
                    <span className="ml-auto text-[12px] font-semibold">{formatDistance(Number(wk.planned_km), units)} planned</span>
                  </div>
                  {wk.focus && <p className="mb-1 text-[11px] text-black/70">{wk.focus}</p>}
                  {rows.length ? table(rows) : <p className="py-1 text-[12px] text-black/60">Rest week — no scheduled sessions.</p>}
                </section>
              );
            })}
            {orphans.length > 0 && (
              <section style={{ pageBreakInside: "avoid", breakInside: "avoid" }}>
                <h2 className="mb-1 border-b border-black/40 pb-1 text-[15px] font-bold">Other sessions</h2>
                {table(orphans)}
              </section>
            )}
          </div>
        )}
        <footer className="mt-8 border-t border-black/20 pt-2 text-[10px] text-black/50">Fuel Run · general training guidance, not medical advice. Stop and seek advice if you feel pain, dizziness or chest discomfort.</footer>
      </article>
    </div>
  );
}
