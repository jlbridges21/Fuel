"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { AlertTriangle, BarChart3, CalendarCheck, ChevronLeft, ChevronRight, Gauge, History, Plus, RefreshCw, Sparkles, Trash2, Trophy } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { toast } from "sonner";
import { RunHeader } from "@/components/run/header";
import { CATEGORY, RunEmpty } from "@/components/run/ui";
import { Button, Card, cn, Field, Input, Segmented, Select, Skeleton, Tag } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { useUnits } from "@/lib/client/run";
import { addDaysIso, todayIn } from "@/lib/dates";
import { RECORD_DISTANCES, type Adherence, type LoadSummary, type WeekStat } from "@/lib/run/analytics";
import { distUnit, formatDistance, formatDuration, formatPace, fromUnitDistance, KM_PER_MI, paceUnit, paceValue, parseDuration, toUnitDistance, type Units, formatTimeDigits } from "@/lib/run/units";
import { typeLabel, type Category } from "@/lib/run/workout-model";

const WeeklyMileageChart = dynamic(() => import("@/components/run/progress-charts").then((m) => m.WeeklyMileageChart), { ssr: false, loading: () => <Skeleton className="h-[220px]" /> });
const MonthlyChart = dynamic(() => import("@/components/run/progress-charts").then((m) => m.MonthlyChart), { ssr: false, loading: () => <Skeleton className="h-[180px]" /> });
const TrendLine = dynamic(() => import("@/components/run/progress-charts").then((m) => m.TrendLine), { ssr: false, loading: () => <Skeleton className="h-[180px]" /> });

// ---------------------------------------------------------------------------------------- API types

type RangeKey = "1w" | "1m" | "3m" | "6m" | "1y" | "all" | "custom";
type PredResult = null | { distanceKm: number; unsupported: true; reason: string } | { distanceKm: number; time: number; low: number; high: number; confidence: "high" | "moderate" | "low"; notes: string[]; unsupported?: undefined };
interface RecordRow {
  id: string;
  record_type: string;
  distance_km: number | string | null;
  duration_s: number | string | null;
  value: number | string | null;
  achieved_on: string;
  source: "auto" | "manual" | "race";
  race_name: string | null;
  notes: string | null;
}
interface RaceRow {
  id: string;
  name: string;
  race_date: string;
  distance_km: number | string | null;
  distance_key: string | null;
  status: string;
  result_time_s: number | string | null;
  target_time_s: number | string | null;
  priority: string | null;
}
interface RepAnalysis {
  completed: number;
  prescribed: number | null;
  completion: number | null;
  avgPace: number;
  variation: number;
  consistency: string;
}
interface ProgressResponse {
  range: { from: string; to: string; key: RangeKey };
  overview: { totalKm: number; totalTimeS: number; runs: number; avgWeeklyKm: number; longest: { km: number | null; date: string } | null; avgPace: number | null; hardSessions: number };
  weekly: WeekStat[];
  monthly: Record<string, number>;
  byCategory: Record<string, number>;
  longRuns: Array<{ date: string; km: number | null; pace: number | null }>;
  easyPace: Array<{ date: string; pace: number; hr: number | null; rpe: number | null }>;
  aerobic: { paceChange: number; hrChange: number | null; n: number } | null;
  intervals: Array<{ date: string; type: string | null; pace: number; rpe: number | null }>;
  repAnalysis: RepAnalysis[];
  load: LoadSummary;
  adherence: Adherence | null;
  predictions: Array<{ key: string; label: string; km: number; result: PredResult }>;
  fitness: { index: number | null; previous: number | string | null; confidence: string; history: Array<{ index_value: number | string | null; confidence: string; reason: string; created_at: string }> };
  records: RecordRow[];
  races: RaceRow[];
  coverage: { total: number; withHr: number; withRpe: number; sources: string[] };
  plan: { id: string; title: string } | null;
}
interface WeekReviewStats {
  plannedKm: number;
  completedKm: number | null;
  plannedWorkouts: number;
  completedWorkouts: number;
  skipped: number;
  unplanned: number;
  longestKm: number | null;
  avgRpe: number | null;
}
interface Review {
  week_start: string;
  stats: WeekReviewStats;
  narrative: string | null;
  ai_generated: boolean;
}
interface ReviewResponse {
  review: Review;
  complete?: boolean;
}

const num = (v: unknown): number | null => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const fmtDate = (d: string) => format(parseISO(d), "MMM d, yyyy");
const fmtShort = (d: string) => format(parseISO(d), "EEE, MMM d");
/** s/km → seconds per user unit (for charting) */
const paceInUnit = (sPerKm: number, units: Units) => (units === "imperial" ? sPerKm * KM_PER_MI : sPerKm);

// ---------------------------------------------------------------------------------------- range persistence

const RANGE_KEY = "fuel-run-progress-range";
interface StoredRange {
  range: RangeKey;
  from: string;
  to: string;
}
const RANGES: Array<{ value: RangeKey; label: string }> = [
  { value: "1w", label: "1W" },
  { value: "1m", label: "1M" },
  { value: "3m", label: "3M" },
  { value: "6m", label: "6M" },
  { value: "1y", label: "1Y" },
  { value: "all", label: "All" },
  { value: "custom", label: "Custom" },
];
const noopSubscribe = () => () => {};
function readStoredRange(): string | null {
  try {
    return localStorage.getItem(RANGE_KEY);
  } catch {
    return null;
  }
}
function parseStored(raw: string | null): StoredRange | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<StoredRange>;
    if (!v.range || !RANGES.some((r) => r.value === v.range)) return null;
    return { range: v.range, from: typeof v.from === "string" ? v.from : "", to: typeof v.to === "string" ? v.to : "" };
  } catch {
    return null;
  }
}
function writeStored(v: StoredRange) {
  try {
    localStorage.setItem(RANGE_KEY, JSON.stringify(v));
  } catch {
    /* storage unavailable */
  }
}

// ---------------------------------------------------------------------------------------- page

const SECTIONS = ["Overview", "Mileage", "Pace", "Performance", "Load", "Records", "Adherence"] as const;
type SectionKey = (typeof SECTIONS)[number];

export default function RunProgressPage() {
  const units = useUnits();
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const storedRaw = useSyncExternalStore(noopSubscribe, readStoredRange, () => null);
  const stored = useMemo(() => parseStored(storedRaw), [storedRaw]);
  const [chosen, setChosen] = useState<StoredRange | null>(null);
  const sel: StoredRange = chosen ?? stored ?? { range: "3m", from: "", to: "" };
  const [section, setSection] = useState<SectionKey>("Overview");

  const update = (next: Partial<StoredRange>) => {
    const v = { ...sel, ...next };
    setChosen(v);
    writeStored(v);
  };

  const customReady = sel.range !== "custom" || (Boolean(sel.from) && Boolean(sel.to) && sel.from <= sel.to);
  const qs = sel.range === "custom" ? `range=custom&from=${sel.from}&to=${sel.to}` : `range=${sel.range}`;
  const q = useQuery({
    queryKey: ["run", "progress", qs],
    queryFn: () => api<ProgressResponse>(`/api/run/progress?${qs}`),
    enabled: hydrated && customReady,
    staleTime: 60_000,
  });

  return (
    <div className="mx-auto max-w-xl">
      <RunHeader subtitle="Progress" />
      <div className="space-y-4 px-4 pb-8 pt-2">
        <div className="space-y-2">
          <Segmented size="sm" value={sel.range} onChange={(v) => update({ range: v })} options={RANGES} className="[&>button]:min-h-10" />
          {sel.range === "custom" && (
            <div className="grid grid-cols-2 gap-2">
              <Field label="From" htmlFor="run-prog-from">
                <Input id="run-prog-from" type="date" value={sel.from} max={sel.to || undefined} onChange={(e) => update({ from: e.target.value })} />
              </Field>
              <Field label="To" htmlFor="run-prog-to">
                <Input id="run-prog-to" type="date" value={sel.to} min={sel.from || undefined} onChange={(e) => update({ to: e.target.value })} />
              </Field>
              {sel.from && sel.to && sel.from > sel.to && <p className="col-span-2 text-xs text-danger">The start date is after the end date.</p>}
            </div>
          )}
        </div>

        <div role="tablist" aria-label="Progress sections" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
          {SECTIONS.map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={section === s}
              onClick={() => setSection(s)}
              className={cn("h-10 shrink-0 rounded-full px-4 text-sm font-semibold transition", section === s ? "bg-primary text-on-primary" : "bg-muted text-fg-muted hover:text-fg")}
            >
              {s}
            </button>
          ))}
        </div>

        {sel.range === "custom" && !customReady ? (
          <Card className="p-4 text-sm text-fg-muted">Choose a start and end date to see your progress for a custom range.</Card>
        ) : section === "Records" ? (
          <RecordsSection units={units} />
        ) : q.isError ? (
          <ErrorCard message={errorMessage(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
        ) : !q.data ? (
          <LoadingSkeleton />
        ) : q.data.overview.runs === 0 && q.data.range.key === "all" && section !== "Adherence" ? (
          <Card>
            <RunEmpty
              title="No runs yet"
              body="Once you log or sync a run, your mileage, pace trends and records show up here."
              action={
                <Link href="/run" className="inline-flex h-11 items-center rounded-2xl bg-primary px-4 text-[15px] font-semibold text-on-primary">
                  Go to Fuel Run
                </Link>
              }
            />
          </Card>
        ) : (
          <div className={cn("space-y-4 transition-opacity", q.isFetching && "opacity-70")} aria-busy={q.isFetching}>
            {section === "Overview" && <OverviewSection d={q.data} units={units} />}
            {section === "Mileage" && <MileageSection d={q.data} units={units} />}
            {section === "Pace" && <PaceSection d={q.data} units={units} />}
            {section === "Performance" && <PerformanceSection d={q.data} units={units} />}
            {section === "Load" && <LoadSection d={q.data} units={units} />}
            {section === "Adherence" && <AdherenceSection d={q.data} units={units} />}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------- shared bits

function LoadingSkeleton() {
  return (
    <div className="space-y-3" aria-label="Loading progress">
      <div className="grid grid-cols-2 gap-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-[74px]" />
        ))}
      </div>
      <Skeleton className="h-40" />
      <Skeleton className="h-32" />
    </div>
  );
}

function ErrorCard({ message, onRetry, retrying }: { message: string; onRetry: () => void; retrying?: boolean }) {
  return (
    <Card className="space-y-3 p-4" role="alert">
      <div className="flex items-center gap-2 font-semibold">
        <AlertTriangle className="h-5 w-5 text-warning" aria-hidden /> Couldn&apos;t load progress
      </div>
      <p className="text-sm text-fg-muted">{message}</p>
      <Button variant="outline" onClick={onRetry} loading={retrying}>
        <RefreshCw className="h-4 w-4" aria-hidden /> Try again
      </Button>
    </Card>
  );
}

function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <Card className="p-3.5">
      <div className="text-xs text-fg-muted">{label}</div>
      <div className="mt-0.5 text-xl font-extrabold tabular">{value}</div>
      {sub && <div className="text-[11px] text-fg-subtle">{sub}</div>}
    </Card>
  );
}

function CardTitle({ icon, children, right }: { icon?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-1.5 font-bold">
        {icon}
        {children}
      </h2>
      {right}
    </div>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-[11px] leading-snug text-fg-subtle">{children}</p>;
}

function SectionEmpty({ title, body }: { title: string; body?: ReactNode }) {
  return (
    <Card>
      <RunEmpty icon={BarChart3} title={title} body={body} />
    </Card>
  );
}

const CONF_TONE: Record<string, "success" | "primary" | "warning" | "neutral"> = { high: "success", moderate: "primary", low: "warning", none: "neutral" };
function ConfidenceTag({ c }: { c: string }) {
  return <Tag tone={CONF_TONE[c] ?? "neutral"}>{c === "none" ? "No confidence" : `${c[0].toUpperCase()}${c.slice(1)} confidence`}</Tag>;
}

// ---------------------------------------------------------------------------------------- overview

function OverviewSection({ d, units }: { d: ProgressResponse; units: Units }) {
  const o = d.overview;
  return (
    <>
      {o.runs === 0 ? (
        <Card>
          <RunEmpty
            title="No runs in this period"
            body="Try a longer range, or log a run to start tracking."
            action={
              <Link href="/run" className="inline-flex h-11 items-center rounded-2xl bg-primary px-4 text-[15px] font-semibold text-on-primary">
                Go to Fuel Run
              </Link>
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Stat label="Total distance" value={formatDistance(o.totalKm, units)} />
          <Stat label="Moving time" value={formatDuration(o.totalTimeS)} />
          <Stat label="Runs" value={o.runs} sub={o.hardSessions ? `${o.hardSessions} hard session${o.hardSessions === 1 ? "" : "s"}` : undefined} />
          <Stat label="Avg weekly" value={formatDistance(o.avgWeeklyKm, units)} />
          <Stat label="Longest run" value={formatDistance(o.longest?.km ?? null, units)} sub={o.longest ? fmtShort(o.longest.date) : undefined} />
          <Stat label="Avg pace" value={formatPace(o.avgPace, units)} sub="Total time ÷ total distance" />
        </div>
      )}
      <PredictionsCard d={d} />
      <WeeklyReviewCard units={units} />
      {d.races.length > 0 && (
        <Card className="space-y-2 p-4">
          <CardTitle icon={<Trophy className="h-4 w-4 text-primary" aria-hidden />}>Recent races</CardTitle>
          <ul className="divide-y divide-line">
            {d.races.slice(0, 3).map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2.5">
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-semibold">{r.name}</span>
                  <span className="block text-xs text-fg-muted">
                    {fmtDate(r.race_date)} · {formatDistance(num(r.distance_km), units)}
                  </span>
                </span>
                <span className="text-right text-sm font-bold tabular">{formatDuration(num(r.result_time_s))}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function PredictionsCard({ d }: { d: ProgressResponse }) {
  return (
    <Card className="space-y-3 p-4">
      <CardTitle icon={<Gauge className="h-4 w-4 text-primary" aria-hidden />} right={d.fitness.index !== null ? <ConfidenceTag c={d.fitness.confidence} /> : undefined}>
        Race estimates
      </CardTitle>
      {d.fitness.index === null ? (
        <p className="text-sm text-fg-muted">Not enough recent data for a fitness estimate yet. A race result or a hard, steady effort of 3 km or more helps.</p>
      ) : (
        <ul className="divide-y divide-line">
          {d.predictions.map((p) => (
            <li key={p.key} className="py-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[15px] font-semibold">{p.label}</span>
                {p.result && !p.result.unsupported ? (
                  <span className="text-right text-sm font-bold tabular">
                    {formatDuration(p.result.low)}–{formatDuration(p.result.high)}
                  </span>
                ) : (
                  <span className="text-xs text-fg-subtle">No estimate</span>
                )}
              </div>
              {p.result && !p.result.unsupported ? (
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <ConfidenceTag c={p.result.confidence} />
                  {p.result.notes[0] && <span className="text-xs text-fg-muted">{p.result.notes[0]}</span>}
                </div>
              ) : (
                <p className="mt-0.5 text-xs text-fg-muted">{p.result?.unsupported ? p.result.reason : "Not enough data."}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      <Note>Estimates from your recent training and results — not guarantees. Course, weather and pacing all change the outcome.</Note>
    </Card>
  );
}

function ReviewStats({ s, units }: { s: WeekReviewStats; units: Units }) {
  const items: Array<[string, string]> = [];
  items.push(["Distance", s.plannedKm ? `${formatDistance(s.completedKm, units)} of ${formatDistance(s.plannedKm, units)}` : formatDistance(s.completedKm, units)]);
  if (s.plannedWorkouts) items.push(["Runs", `${s.completedWorkouts} of ${s.plannedWorkouts}`]);
  if (s.longestKm) items.push(["Longest", formatDistance(s.longestKm, units)]);
  if (s.avgRpe !== null && s.avgRpe !== undefined) items.push(["Avg effort", `RPE ${s.avgRpe}`]);
  if (s.unplanned) items.push(["Unplanned", String(s.unplanned)]);
  return (
    <dl className="grid grid-cols-2 gap-2">
      {items.map(([k, v]) => (
        <div key={k} className="rounded-xl bg-muted px-3 py-2">
          <dt className="text-[11px] text-fg-muted">{k}</dt>
          <dd className="text-sm font-semibold tabular">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const reviewHasData = (s: WeekReviewStats | undefined) => Boolean(s && (s.plannedWorkouts || s.completedKm));

function WeeklyReviewCard({ units }: { units: Units }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["run", "review", "last"], queryFn: () => api<ReviewResponse>("/api/run/review"), staleTime: 10 * 60_000 });
  const [writing, setWriting] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  if (q.isLoading) return <Skeleton className="h-36" />;
  if (q.isError) return <ErrorCard message={errorMessage(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />;
  const r = q.data?.review;
  if (!r) return null;
  const canWrite = !r.ai_generated && q.data?.complete !== false && reviewHasData(r.stats);

  const write = async () => {
    setWriting(true);
    try {
      const res = await api<{ review: Review }>("/api/run/review", { method: "POST", json: { week: r.week_start } });
      qc.setQueryData<ReviewResponse>(["run", "review", "last"], (old) => ({ ...old, review: res.review }));
      qc.invalidateQueries({ queryKey: ["run", "review", "history"] });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setWriting(false);
    }
  };

  return (
    <Card className="space-y-3 p-4">
      <CardTitle icon={<CalendarCheck className="h-4 w-4 text-primary" aria-hidden />} right={r.ai_generated ? <Tag tone="primary"><Sparkles className="h-3 w-3" aria-hidden />AI</Tag> : undefined}>
        Week of {format(parseISO(r.week_start), "MMM d")}
      </CardTitle>
      {r.narrative && <p className="text-sm leading-relaxed text-fg">{r.narrative}</p>}
      {r.stats && <ReviewStats s={r.stats} units={units} />}
      <div className="flex flex-wrap gap-2">
        {canWrite && (
          <Button size="sm" variant="secondary" onClick={write} loading={writing} className="min-h-10">
            <Sparkles className="h-4 w-4" aria-hidden /> Write AI summary
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => setHistoryOpen(true)} className="min-h-10">
          <History className="h-4 w-4" aria-hidden /> Previous weeks
        </Button>
      </div>
      <PreviousWeeksSheet open={historyOpen} onOpenChange={setHistoryOpen} lastWeek={r.week_start} units={units} />
    </Card>
  );
}

function PreviousWeeksSheet({ open, onOpenChange, lastWeek, units }: { open: boolean; onOpenChange: (v: boolean) => void; lastWeek: string; units: Units }) {
  const weeks = useMemo(() => Array.from({ length: 8 }, (_, i) => addDaysIso(lastWeek, -7 * i)), [lastWeek]);
  const q = useQuery({
    queryKey: ["run", "review", "history", lastWeek],
    queryFn: () => Promise.all(weeks.map((w) => api<ReviewResponse>(`/api/run/review?week=${w}`).then((x) => x.review))),
    enabled: open,
    staleTime: 10 * 60_000,
  });
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Previous weeks" description="Your last 8 weekly reviews">
      {q.isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      ) : q.isError ? (
        <ErrorCard message={errorMessage(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
      ) : (
        <ul className="space-y-2">
          {(q.data ?? []).map((r) => (
            <li key={r.week_start} className="rounded-2xl border border-line bg-card p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">Week of {format(parseISO(r.week_start), "MMM d, yyyy")}</span>
                <span className="flex items-center gap-1.5">
                  {r.ai_generated && (
                    <Tag tone="primary">
                      <Sparkles className="h-3 w-3" aria-hidden />
                      AI
                    </Tag>
                  )}
                  <span className="text-sm font-bold tabular">{reviewHasData(r.stats) ? formatDistance(r.stats.completedKm, units) : "No data"}</span>
                </span>
              </div>
              {r.narrative && <p className="mt-1 text-xs leading-relaxed text-fg-muted">{r.narrative}</p>}
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------- mileage

function MileageSection({ d, units }: { d: ProgressResponse; units: Units }) {
  const [selected, setSelected] = useState<number | null>(null);
  const u = distUnit(units);
  const conv = (km: number | null) => (km === null ? null : Math.round(toUnitDistance(km, units) * 10) / 10);
  const maxVal = Math.max(1, ...d.weekly.flatMap((w) => [conv(w.completedKm) ?? 0, conv(w.plannedKm) ?? 0]));
  const bars = d.weekly.map((w) => ({ week: w.week, completed: w.data === "none" ? null : conv(w.completedKm), planned: conv(w.plannedKm), noData: w.data === "none" ? maxVal : null }));
  const withData = d.weekly.filter((w) => w.data !== "none");
  const noDataWeeks = d.weekly.length - withData.length;
  const sel = selected !== null && selected < d.weekly.length ? d.weekly[selected] : null;
  const span = (Date.parse(d.range.to) - Date.parse(d.range.from)) / 86_400_000;
  const showMonthly = ["6m", "1y", "all"].includes(d.range.key) || span >= 150;
  const monthly = Object.entries(d.monthly)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, km]) => ({ month, value: conv(km) ?? 0 }));
  const longRuns = d.longRuns.filter((r) => r.km).map((r) => ({ date: r.date, value: conv(r.km)! }));
  const cats = Object.entries(d.byCategory)
    .filter(([, km]) => km > 0)
    .sort(([, a], [, b]) => b - a);
  const catTotal = cats.reduce((s, [, km]) => s + km, 0);
  const summary = withData.length ? `Weekly distance for ${d.weekly.length} weeks. Completed ranges from ${formatDistance(Math.min(...withData.map((w) => w.completedKm)), units)} to ${formatDistance(Math.max(...withData.map((w) => w.completedKm)), units)}${noDataWeeks ? `; ${noDataWeeks} week${noDataWeeks === 1 ? "" : "s"} with no data` : ""}.` : "No weekly data in this range.";

  if (!d.weekly.length || !withData.length) return <SectionEmpty title="No mileage in this range" body="Log or sync runs to see weekly distance." />;

  return (
    <>
      <Card className="space-y-3 p-4">
        <CardTitle>Weekly distance</CardTitle>
        <div role="img" aria-label={summary}>
          <WeeklyMileageChart data={bars} unit={u} selected={selected} onSelect={setSelected} />
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted" aria-hidden>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm bg-primary" /> Completed
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm border-[1.5px] border-dashed border-primary" /> Planned
          </span>
          {noDataWeeks > 0 && (
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-sm border border-line bg-muted" /> No data
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 rounded-2xl bg-muted p-1.5">
          <button
            type="button"
            aria-label="Previous week"
            className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-card disabled:opacity-40"
            disabled={sel === null ? false : selected === 0}
            onClick={() => setSelected((i) => (i === null ? d.weekly.length - 1 : Math.max(0, i - 1)))}
          >
            <ChevronLeft className="h-5 w-5" aria-hidden />
          </button>
          <div className="min-w-0 flex-1 text-center text-sm" aria-live="polite">
            {sel ? (
              <>
                <div className="font-semibold">Week of {format(parseISO(sel.week), "MMM d")}</div>
                <div className="text-xs text-fg-muted tabular">
                  {sel.data === "none" ? "No data" : `${formatDistance(sel.completedKm, units)} completed · ${sel.plannedKm !== null ? `${formatDistance(sel.plannedKm, units)} planned` : "no plan"} · ${sel.runs} run${sel.runs === 1 ? "" : "s"}${sel.longestKm ? ` · longest ${formatDistance(sel.longestKm, units)}` : ""}`}
                  {sel.data === "partial" && " · some runs missing distance"}
                </div>
              </>
            ) : (
              <span className="text-xs text-fg-muted">Tap a week to see its numbers</span>
            )}
          </div>
          <button
            type="button"
            aria-label="Next week"
            className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-card disabled:opacity-40"
            disabled={selected !== null && selected >= d.weekly.length - 1}
            onClick={() => setSelected((i) => (i === null ? d.weekly.length - 1 : Math.min(d.weekly.length - 1, i + 1)))}
          >
            <ChevronRight className="h-5 w-5" aria-hidden />
          </button>
        </div>
      </Card>

      {showMonthly && monthly.length > 0 && (
        <Card className="space-y-3 p-4">
          <CardTitle>Monthly totals</CardTitle>
          <div role="img" aria-label={`Monthly distance for ${monthly.length} months. Highest: ${Math.max(...monthly.map((m) => m.value))} ${u}.`}>
            <MonthlyChart data={monthly} unit={u} />
          </div>
        </Card>
      )}

      {longRuns.length > 0 && (
        <Card className="space-y-3 p-4">
          <CardTitle>Long-run progression</CardTitle>
          <div role="img" aria-label={`${longRuns.length} long runs, from ${longRuns[0].value} ${u} to ${longRuns[longRuns.length - 1].value} ${u}; longest ${Math.max(...longRuns.map((r) => r.value))} ${u}.`}>
            <TrendLine data={longRuns} format={(v) => `${v.toFixed(1)}`} />
          </div>
          <Note>Distance in {u}. Includes planned long runs and unplanned runs of 12 km or more.</Note>
        </Card>
      )}

      {cats.length > 0 && (
        <Card className="space-y-3 p-4">
          <CardTitle>By workout type</CardTitle>
          <ul className="space-y-2.5">
            {cats.map(([key, km]) => {
              const c = CATEGORY[key as Category];
              const pct = catTotal ? Math.round((km / catTotal) * 100) : 0;
              return (
                <li key={key}>
                  <div className="flex items-baseline justify-between text-sm">
                    <span className={cn("font-semibold", c?.color ?? "text-fg-muted")}>{c?.label ?? "Unplanned"}</span>
                    <span className="tabular text-fg-muted">
                      {formatDistance(km, units)} · {pct}%
                    </span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <div className={cn("h-full rounded-full", c?.bg ?? "bg-fg-subtle")} style={{ width: `${pct}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------------------- pace

function PaceSection({ d, units }: { d: ProgressResponse; units: Units }) {
  const easy = d.easyPace.map((p) => ({ date: p.date, value: Math.round(paceInUnit(p.pace, units)) }));
  const a = d.aerobic;
  let aerobicText: string | null = null;
  if (a) {
    const ch = Math.round(Math.abs(paceInUnit(a.paceChange, units)));
    const paceTxt = ch === 0 ? `Typical easy pace unchanged over ${a.n} runs` : `Typical easy pace ${ch} s${paceUnit(units)} ${a.paceChange < 0 ? "faster" : "slower"} over ${a.n} runs`;
    const hrTxt = a.hrChange === null ? "" : a.hrChange === 0 ? "; avg HR unchanged" : `; avg HR ${Math.abs(a.hrChange)} bpm ${a.hrChange < 0 ? "lower" : "higher"}`;
    aerobicText = `${paceTxt}${hrTxt}.`;
  }
  if (!easy.length && !d.intervals.length && !d.repAnalysis.length) return <SectionEmpty title="No pace data yet" body="Easy runs of 3 km or more with distance and time build your pace trend." />;
  return (
    <>
      <Card className="space-y-3 p-4">
        <CardTitle>Easy-run pace</CardTitle>
        {easy.length ? (
          <>
            <div role="img" aria-label={`Easy pace across ${easy.length} comparable runs, from ${paceValue(d.easyPace[0].pace, units)} to ${paceValue(d.easyPace[d.easyPace.length - 1].pace, units)} ${paceUnit(units)}.`}>
              <TrendLine data={easy} format={(v) => formatDuration(v)} reversed />
            </div>
            {aerobicText && <p className="text-sm font-medium">{aerobicText}</p>}
            <Note>Only comparable easy, recovery and long runs (3 km or more, no treadmill). Faster is higher on the chart. Heat, hills and fatigue all affect pace.</Note>
          </>
        ) : (
          <p className="text-sm text-fg-muted">No comparable easy runs in this range.</p>
        )}
      </Card>

      {d.intervals.length > 0 && (
        <Card className="space-y-2 p-4">
          <CardTitle>Quality sessions</CardTitle>
          <ul className="divide-y divide-line">
            {d.intervals
              .slice()
              .reverse()
              .map((s, i) => (
                <li key={`${s.date}-${i}`} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold">{s.type ? typeLabel(s.type) : "Session"}</span>
                    <span className="block text-xs text-fg-muted">{fmtShort(s.date)}</span>
                  </span>
                  <span className="text-right">
                    <span className="block text-sm font-bold tabular">{formatPace(s.pace, units)}</span>
                    {s.rpe !== null && <span className="block text-[11px] text-fg-subtle">RPE {s.rpe}</span>}
                  </span>
                </li>
              ))}
          </ul>
          <Note>Whole-session average pace, including warm-up and recoveries.</Note>
        </Card>
      )}

      {d.repAnalysis.length > 0 && (
        <Card className="space-y-2 p-4">
          <CardTitle>Rep analysis</CardTitle>
          <ul className="divide-y divide-line">
            {d.repAnalysis.map((r, i) => (
              <li key={i} className="flex items-center justify-between gap-3 py-2.5">
                <span>
                  <span className="block text-[15px] font-semibold">
                    {r.completed} rep{r.completed === 1 ? "" : "s"}
                    {r.prescribed ? ` of ${r.prescribed}` : ""}
                  </span>
                  <span className="block text-xs text-fg-muted">
                    Avg {formatPace(r.avgPace, units)} · ±{Math.round(paceInUnit(r.variation, units))} s
                  </span>
                </span>
                <Tag tone={r.consistency === "variable" ? "warning" : "success"}>{r.consistency}</Tag>
              </li>
            ))}
          </ul>
          <Note>Consistency is how much rep paces vary from each other.</Note>
        </Card>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------------------- performance

function PerformanceSection({ d, units }: { d: ProgressResponse; units: Units }) {
  const idx = d.fitness.index;
  const prev = num(d.fitness.previous);
  const diff = idx !== null && prev !== null ? Math.round((idx - prev) * 10) / 10 : null;
  return (
    <>
      <Card className="space-y-2 p-4">
        <CardTitle right={idx !== null ? <ConfidenceTag c={d.fitness.confidence} /> : undefined}>Fitness index</CardTitle>
        {idx === null ? (
          <p className="text-sm text-fg-muted">Not enough data for a fitness estimate yet.</p>
        ) : (
          <div className="flex items-baseline gap-3">
            <span className="text-3xl font-extrabold tabular">{idx.toFixed(1)}</span>
            {diff !== null && (
              <span className={cn("text-sm font-semibold", diff > 0 ? "text-success" : diff < 0 ? "text-warning" : "text-fg-muted")}>
                {diff === 0 ? "No change" : `${diff > 0 ? "+" : "−"}${Math.abs(diff).toFixed(1)}`} vs previous ({prev!.toFixed(1)})
              </span>
            )}
          </div>
        )}
        <Note>A relative estimate of current running fitness from your results. Higher is fitter; it isn&apos;t a lab measurement.</Note>
      </Card>

      <PredictionsCard d={d} />

      {d.fitness.history.length > 0 && (
        <Card className="space-y-2 p-4">
          <CardTitle>Fitness history</CardTitle>
          <ul className="divide-y divide-line">
            {d.fitness.history.map((h, i) => {
              const v = num(h.index_value);
              return (
                <li key={`${h.created_at}-${i}`} className="flex items-start justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block text-xs text-fg-muted">{fmtDate(h.created_at.slice(0, 10))}</span>
                    <span className="block text-sm">{h.reason}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-bold tabular">{v === null ? "—" : v.toFixed(1)}</span>
                    <span className="block text-[11px] text-fg-subtle">{h.confidence}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <Card className="space-y-2 p-4">
        <CardTitle icon={<Trophy className="h-4 w-4 text-primary" aria-hidden />}>Races</CardTitle>
        {d.races.length === 0 ? (
          <p className="text-sm text-fg-muted">No completed races yet.</p>
        ) : (
          <table className="w-full text-sm">
            <caption className="sr-only">Completed races with result and target</caption>
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-fg-subtle">
                <th className="py-1.5 font-semibold">Race</th>
                <th className="py-1.5 text-right font-semibold">Result</th>
                <th className="py-1.5 text-right font-semibold">vs target</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {d.races.map((r) => {
                const res = num(r.result_time_s);
                const tgt = num(r.target_time_s);
                const delta = res !== null && tgt !== null ? res - tgt : null;
                return (
                  <tr key={r.id}>
                    <td className="py-2.5 pr-2">
                      <span className="block font-semibold">{r.name}</span>
                      <span className="block text-xs text-fg-muted">
                        {fmtDate(r.race_date)} · {formatDistance(num(r.distance_km), units)}
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-bold tabular">{formatDuration(res)}</td>
                    <td className={cn("py-2.5 text-right text-xs tabular", delta === null ? "text-fg-subtle" : delta <= 0 ? "text-success" : "text-fg-muted")}>
                      {delta === null ? (tgt === null ? "No target" : "—") : delta === 0 ? "On target" : `${delta < 0 ? "−" : "+"}${formatDuration(Math.abs(delta))}`}
                      {tgt !== null && <span className="block text-[11px] text-fg-subtle">target {formatDuration(tgt)}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}

// ---------------------------------------------------------------------------------------- load

function LoadSection({ d, units }: { d: ProgressResponse; units: Units }) {
  const l = d.load;
  const pct = Math.round(l.loadCoverage * 100);
  return (
    <>
      <Card className="space-y-3 p-4">
        <CardTitle>Recent running volume</CardTitle>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-muted px-2 py-2.5">
            <div className="text-[11px] text-fg-muted">Last 7 days</div>
            <div className="text-base font-bold tabular">{formatDistance(l.acuteKm, units)}</div>
          </div>
          <div className="rounded-xl bg-muted px-2 py-2.5">
            <div className="text-[11px] text-fg-muted">28-day weekly avg</div>
            <div className="text-base font-bold tabular">{formatDistance(l.chronicKm, units)}</div>
          </div>
          <div className="rounded-xl bg-muted px-2 py-2.5">
            <div className="text-[11px] text-fg-muted">Ratio</div>
            <div className="text-base font-bold tabular">{l.ratio === null ? "—" : l.ratio.toFixed(2)}</div>
          </div>
        </div>
        {l.ratio === null && <p className="text-xs text-fg-muted">The ratio appears once your recent weekly average is at least {formatDistance(5, units)}.</p>}
        <p className="text-sm text-fg-muted">
          {l.hardSessions7} demanding session{l.hardSessions7 === 1 ? "" : "s"} in the last 7 days.
        </p>
        <Note>A trend indicator, not an injury predictor. It compares this week with your recent average and is always computed over the last 28 days, whatever range is selected.</Note>
      </Card>

      <Card className="space-y-2 p-4">
        <CardTitle>Session effort load</CardTitle>
        {l.acuteLoad === null && l.chronicLoad === null ? (
          <p className="text-sm text-fg-muted">Rate your effort (RPE) after runs to see session load — minutes × RPE.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="rounded-xl bg-muted px-2 py-2.5">
                <div className="text-[11px] text-fg-muted">Last 7 days</div>
                <div className="text-base font-bold tabular">{l.acuteLoad ?? "—"}</div>
              </div>
              <div className="rounded-xl bg-muted px-2 py-2.5">
                <div className="text-[11px] text-fg-muted">28-day weekly avg</div>
                <div className="text-base font-bold tabular">{l.chronicLoad ?? "—"}</div>
              </div>
            </div>
            <Note>Based on {pct}% of sessions in the last 28 days that have an effort rating{pct < 70 ? " — rate more runs for a fuller picture" : ""}.</Note>
          </>
        )}
      </Card>

      <Card className="space-y-2 p-4">
        <CardTitle>Notes</CardTitle>
        {l.flags.length ? (
          <ul className="space-y-2">
            {l.flags.map((f) => (
              <li key={f} className="flex gap-2 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
                {f}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-fg-muted">Nothing stands out in your recent volume.</p>
        )}
      </Card>
    </>
  );
}

// ---------------------------------------------------------------------------------------- adherence

function AdherenceSection({ d, units }: { d: ProgressResponse; units: Units }) {
  const a = d.adherence;
  if (!a)
    return (
      <Card>
        <RunEmpty
          icon={CalendarCheck}
          title="No training plan"
          body="Adherence compares what you ran with your plan. Create a plan to track it."
          action={
            <Link href="/run" className="inline-flex h-11 items-center rounded-2xl bg-primary px-4 text-[15px] font-semibold text-on-primary">
              Go to Fuel Run
            </Link>
          }
        />
      </Card>
    );
  const rows: Array<[string, number]> = [
    ["Scheduled", a.scheduled],
    ["Completed", a.completed],
    ["Partial", a.partial],
    ["Skipped", a.skipped],
    ["Missed", a.missed],
    ["Moved", a.moved],
  ];
  return (
    <Card className="space-y-3 p-4">
      <CardTitle right={d.plan ? <span className="truncate text-xs text-fg-muted">{d.plan.title}</span> : undefined}>Plan adherence</CardTitle>
      {a.scheduled === 0 ? (
        <p className="text-sm text-fg-muted">No scheduled runs from your current plan fall in this range yet.</p>
      ) : (
        <>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-extrabold tabular">{a.rate === null ? "—" : `${Math.round(a.rate * 100)}%`}</span>
            <span className="text-sm text-fg-muted">of due sessions done (partials count half)</span>
          </div>
          <dl className="grid grid-cols-3 gap-2">
            {rows.map(([k, v]) => (
              <div key={k} className="rounded-xl bg-muted px-2 py-2 text-center">
                <dt className="text-[11px] text-fg-muted">{k}</dt>
                <dd className="text-base font-bold tabular">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="text-sm">
            <span className="font-semibold tabular">{formatDistance(a.completedKm, units)}</span> completed of <span className="font-semibold tabular">{formatDistance(a.plannedKm, units)}</span> planned
          </p>
        </>
      )}
      <Note>Sessions cancelled for illness, travel or an approved plan adjustment don&apos;t count against you. Running further than prescribed isn&apos;t counted as extra. Measured against your current plan only.</Note>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------- records

const recordLabel = (r: RecordRow, units: Units) => (r.record_type === "longest_run" ? "Longest run" : (RECORD_DISTANCES.find((x) => x.key === r.record_type)?.label ?? formatDistance(num(r.distance_km), units)));
const SOURCE_TAG: Record<RecordRow["source"], { label: string; tone: "neutral" | "primary" | "success" }> = { manual: { label: "Manual", tone: "neutral" }, auto: { label: "Auto", tone: "primary" }, race: { label: "Race", tone: "success" } };

function RecordsSection({ units }: { units: Units }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["run", "records"], queryFn: () => api<{ records: RecordRow[] }>("/api/run/records"), staleTime: 60_000 });
  const [adding, setAdding] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const groups = useMemo(() => {
    const recs = q.data?.records ?? [];
    const byType = new Map<string, RecordRow[]>();
    for (const r of recs) byType.set(r.record_type, [...(byType.get(r.record_type) ?? []), r]);
    for (const [k, list] of byType) {
      list.sort((a, b) => (k === "longest_run" ? (num(b.value ?? b.distance_km) ?? 0) - (num(a.value ?? a.distance_km) ?? 0) : (num(a.duration_s) ?? Infinity) - (num(b.duration_s) ?? Infinity)));
    }
    const order = RECORD_DISTANCES.map((x) => x.key as string);
    const standard = [...byType.entries()].filter(([k]) => order.includes(k)).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
    const other = [...byType.entries()].filter(([k]) => !order.includes(k) && k !== "longest_run").sort(([, a], [, b]) => (num(a[0].distance_km) ?? 0) - (num(b[0].distance_km) ?? 0));
    return { standard: [...standard, ...other], longest: byType.get("longest_run") ?? [] };
  }, [q.data]);

  const remove = async (id: string) => {
    setDeleting(id);
    try {
      await api("/api/run/records", { method: "POST", json: { action: "delete", id } });
      qc.invalidateQueries({ queryKey: ["run", "records"] });
      qc.invalidateQueries({ queryKey: ["run", "progress"] });
      toast.success("Record deleted");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setDeleting(null);
      setConfirmId(null);
    }
  };

  const row = (r: RecordRow, best: boolean) => {
    const dur = num(r.duration_s);
    const dist = num(r.distance_km);
    const isLongest = r.record_type === "longest_run";
    const src = SOURCE_TAG[r.source] ?? SOURCE_TAG.manual;
    return (
      <li key={r.id} className={cn("flex items-center gap-3 py-2.5", !best && "opacity-75")}>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className={cn("tabular", best ? "text-[15px] font-bold" : "text-sm font-medium")}>{isLongest ? formatDistance(num(r.value) ?? dist, units) : formatDuration(dur)}</span>
            <Tag tone={src.tone}>{src.label}</Tag>
            {best && <Tag tone="primary">Best</Tag>}
          </span>
          <span className="block truncate text-xs text-fg-muted">
            {fmtDate(r.achieved_on)}
            {!isLongest && dur && dist ? ` · ${formatPace(dur / dist, units)}` : isLongest && dur ? ` · ${formatDuration(dur)}` : ""}
            {r.race_name ? ` · ${r.race_name}` : ""}
            {r.notes ? ` · ${r.notes}` : ""}
          </span>
        </span>
        {confirmId === r.id ? (
          <span className="flex shrink-0 gap-1">
            <Button size="sm" variant="ghost" className="min-h-10" onClick={() => setConfirmId(null)}>
              Cancel
            </Button>
            <Button size="sm" variant="danger" className="min-h-10" loading={deleting === r.id} onClick={() => remove(r.id)}>
              Delete
            </Button>
          </span>
        ) : (
          <button type="button" aria-label={`Delete ${recordLabel(r, units)} record from ${fmtDate(r.achieved_on)}`} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-fg-subtle hover:bg-muted hover:text-danger" onClick={() => setConfirmId(r.id)}>
            <Trash2 className="h-4 w-4" aria-hidden />
          </button>
        )}
      </li>
    );
  };

  if (q.isLoading) return <LoadingSkeleton />;
  if (q.isError) return <ErrorCard message={errorMessage(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />;
  const empty = !groups.standard.length && !groups.longest.length;

  return (
    <>
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setAdding(true)} className="min-h-10">
          <Plus className="h-4 w-4" aria-hidden /> Add record
        </Button>
      </div>
      {empty ? (
        <Card>
          <RunEmpty icon={Trophy} title="No records yet" body="Records appear automatically from runs that cover a standard distance, or add one you already hold." />
        </Card>
      ) : (
        <>
          {groups.standard.length > 0 && (
            <Card className="space-y-1 p-4">
              <CardTitle>Distance records</CardTitle>
              {groups.standard.map(([key, list]) => (
                <div key={key} className="pt-2">
                  <h3 className="text-[13px] font-semibold uppercase tracking-wide text-fg-muted">{recordLabel(list[0], units)}</h3>
                  <ul className="divide-y divide-line">{list.map((r, i) => row(r, i === 0))}</ul>
                </div>
              ))}
            </Card>
          )}
          {groups.longest.length > 0 && (
            <Card className="space-y-1 p-4">
              <CardTitle>Longest run</CardTitle>
              <ul className="divide-y divide-line">{groups.longest.map((r, i) => row(r, i === 0))}</ul>
            </Card>
          )}
        </>
      )}
      <Note>Automatic records only come from runs that cover the full distance or uniform splits — never estimated from average pace. Treadmill runs are excluded.</Note>
      <AddRecordSheet open={adding} onOpenChange={setAdding} units={units} />
    </>
  );
}

function AddRecordSheet({ open, onOpenChange, units }: { open: boolean; onOpenChange: (v: boolean) => void; units: Units }) {
  const qc = useQueryClient();
  const me = useMe();
  const today = todayIn(me.data?.profile.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [distKey, setDistKey] = useState<string>("5k");
  const [custom, setCustom] = useState("");
  const [time, setTime] = useState("");
  const [date, setDate] = useState("");
  const [race, setRace] = useState("");
  const [saving, setSaving] = useState(false);

  const std = RECORD_DISTANCES.find((x) => x.key === distKey);
  const customVal = Number(custom);
  const km = std ? std.km : custom && Number.isFinite(customVal) && customVal > 0 ? fromUnitDistance(customVal, units) : null;
  const secs = parseDuration(time);
  const when = date || today;
  const valid = km !== null && km <= 400 && secs !== null && secs <= 400000 && when <= today;

  const reset = () => {
    setDistKey("5k");
    setCustom("");
    setTime("");
    setDate("");
    setRace("");
  };

  const save = async () => {
    if (!valid || km === null || secs === null) return;
    setSaving(true);
    try {
      await api("/api/run/records", { method: "POST", json: { action: "add", record_type: std ? std.key : "custom", distance_km: Math.round(km * 1000) / 1000, duration_s: secs, achieved_on: when, race_name: race.trim() || null } });
      qc.invalidateQueries({ queryKey: ["run", "records"] });
      qc.invalidateQueries({ queryKey: ["run", "progress"] });
      toast.success("Record added");
      reset();
      onOpenChange(false);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Add a record" description="Saved as a manual record.">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Distance" htmlFor="rec-dist">
          <Select id="rec-dist" value={distKey} onChange={(e) => setDistKey(e.target.value)}>
            {RECORD_DISTANCES.map((x) => (
              <option key={x.key} value={x.key}>
                {x.label}
              </option>
            ))}
            <option value="custom">Custom distance</option>
          </Select>
        </Field>
        {!std && (
          <Field label={`Custom distance (${distUnit(units)})`} htmlFor="rec-custom">
            <Input id="rec-custom" inputMode="decimal" type="number" min="0" step="0.01" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={units === "imperial" ? "e.g. 3.1" : "e.g. 5"} />
          </Field>
        )}
        <Field label="Time" htmlFor="rec-time" hint={secs ? `${formatDuration(secs)}${km ? ` · ${formatPace(secs / km, units)}` : ""}` : "h:mm:ss or mm:ss"}>
          <Input id="rec-time" inputMode="numeric" value={time} onChange={(e) => setTime(formatTimeDigits(e.target.value))} placeholder="22:45" autoComplete="off" />
        </Field>
        <Field label="Date" htmlFor="rec-date">
          <Input id="rec-date" type="date" value={when} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Race name (optional)" htmlFor="rec-race">
          <Input id="rec-race" value={race} maxLength={100} onChange={(e) => setRace(e.target.value)} placeholder="e.g. City 10K" />
        </Field>
        {time && secs === null && <p className="text-xs text-danger">Enter a time like 22:45 or 1:45:30.</p>}
        <Button type="submit" className="w-full" disabled={!valid} loading={saving}>
          Save record
        </Button>
      </form>
    </Sheet>
  );
}
