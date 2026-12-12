"use client";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { openSheet } from "@/components/health/sheet-bus";
import { Button, Card, cn, Segmented, Skeleton } from "@/components/ui/primitives";
import { ProgressBar } from "@/components/ui/rings";
import { activityEmoji, activityLabel, fmtDistance, fmtDuration, WorkoutDetailSheet, WorkoutLine, type WorkoutDetailData } from "@/components/health/workout-detail";
import { api } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { COMPONENT_LABEL, type ComponentKey, type DayScore } from "@/lib/health-score";

const DailyBarChart = dynamic(() => import("./charts").then((m) => m.DailyBarChart), { ssr: false, loading: () => <Skeleton className="h-[200px]" /> });
const ScoreChart = dynamic(() => import("./charts").then((m) => m.ScoreChart), { ssr: false, loading: () => <Skeleton className="h-[200px]" /> });

interface HistoryWorkout extends WorkoutDetailData {
  counted: boolean;
  net_kcal: number | null;
  body_kg: number | null;
}

interface ActivityHistory {
  series: Array<{ date: string; active_kcal: number | null; steps: number | null; workouts: number; workout_kcal: number | null; workout_min: number | null; activities: string[]; adjustment: number; adjustment_planned: number; basis: string; base_calories: number | null; adjusted_calories: number | null; eaten: number | null; source: string | null }>;
  workouts: HistoryWorkout[];
  summary: { workouts: number; workoutDays: number; workoutKcal: number | null; avgWorkoutKcal: number | null; workoutMin: number | null; runWalkKm: number | null; avgActive: number | null; activeDays: number; avgSteps: number | null; stepDays: number; daysAdjusted: number; avgAdjustment: number | null; totalAdjustment: number };
}

type Metric = "workout" | "active" | "steps" | "minutes" | "adjustment";
const METRICS: Array<{ key: Metric; label: string; unit: string; color: string }> = [
  { key: "workout", label: "Workout kcal", unit: "kcal", color: "var(--success)" },
  { key: "active", label: "All-day active", unit: "kcal", color: "var(--success)" },
  { key: "steps", label: "Steps", unit: "steps", color: "var(--primary)" },
  { key: "minutes", label: "Exercise time", unit: "min", color: "var(--primary)" },
  { key: "adjustment", label: "Goal adjustment", unit: "kcal", color: "var(--warning)" },
];

export function ActivityTab() {
  const me = useMe();
  const units = me.data?.profile.units ?? "imperial";
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const [metricPick, setMetric] = useState<Metric | null>(null);
  const [detail, setDetail] = useState<HistoryWorkout | null>(null);
  const [showAll, setShowAll] = useState(false);
  const q = useQuery({ queryKey: ["activity-history", days], queryFn: () => api<ActivityHistory>(`/api/activity/history?days=${days}`) });
  const d = q.data;
  const value = (x: ActivityHistory["series"][number], m: Metric) => (m === "workout" ? x.workout_kcal : m === "active" ? x.active_kcal : m === "steps" ? x.steps : m === "minutes" ? x.workout_min : x.adjustment || null);
  const available = METRICS.filter((m) => (d?.series ?? []).some((x) => value(x, m.key) !== null));
  const metric = available.find((m) => m.key === metricPick) ?? available[0] ?? null;
  const data = metric ? (d?.series ?? []).map((x) => ({ date: x.date, value: value(x, metric.key), target: null })) : [];
  const sm = d?.summary;
  const history = (d?.workouts ?? []).filter((w) => !(w.source === "manual" && w.matched_entry_id && !w.counted));
  const byDate = new Map<string, HistoryWorkout[]>();
  for (const w of d?.workouts ?? []) if (w.counted && w.status === "completed") byDate.set(w.local_date, [...(byDate.get(w.local_date) ?? []), w]);

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <Button className="flex-1" onClick={() => openSheet({ kind: "workout", status: "completed" })}>
          Log workout
        </Button>
        <Button variant="secondary" className="flex-1" onClick={() => openSheet({ kind: "workout", status: "planned" })}>
          Plan workout
        </Button>
      </div>
      <Segmented size="sm" value={days} onChange={setDays} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }]} />
      {!d || !sm ? (
        <Skeleton className="h-64" />
      ) : (
        <>
          <Card className="p-4">
            {available.length > 0 && (
              <div className="no-scrollbar -mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1">
                {available.map((m) => (
                  <button key={m.key} onClick={() => setMetric(m.key)} className={cn("shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold", metric?.key === m.key ? "bg-primary text-white" : "bg-muted text-fg-muted")}>
                    {m.label}
                  </button>
                ))}
              </div>
            )}
            {metric ? <DailyBarChart data={data} color={metric.color} unit={metric.unit} /> : <p className="py-10 text-center text-sm text-fg-muted">No activity in this period yet.</p>}
            {metric?.key === "workout" && <p className="mt-2 text-xs text-fg-subtle">Exercise calories above resting, from your completed workouts.</p>}
            {metric?.key === "active" && <p className="mt-2 text-xs text-fg-subtle">All-day active calories from your watch (includes workouts). Days without data are left blank.</p>}
          </Card>

          <div className="grid grid-cols-2 gap-3" data-testid="activity-summary">
            <Mini label="Workouts" value={`${sm.workouts}`} sub={`on ${plural(sm.workoutDays, "day")}`} />
            <Mini label="Workout calories" value={sm.workoutKcal !== null ? sm.workoutKcal.toLocaleString() : "—"} sub={sm.avgWorkoutKcal !== null ? `avg ${sm.avgWorkoutKcal.toLocaleString()} per workout` : undefined} />
            <Mini label="Exercise time" value={sm.workoutMin !== null ? fmtDuration(sm.workoutMin) ?? "—" : "—"} sub={sm.runWalkKm !== null ? `${fmtDistance(sm.runWalkKm, units)} run/walk` : undefined} />
            <Mini label="Goal adjustments" value={sm.avgAdjustment !== null ? `+${sm.avgAdjustment.toLocaleString()}` : "—"} sub={sm.daysAdjusted ? `avg on ${plural(sm.daysAdjusted, "day")} · +${sm.totalAdjustment.toLocaleString()} total` : "no adjusted days"} />
            {sm.avgActive !== null && <Mini label="Avg active kcal" value={sm.avgActive.toLocaleString()} sub={`${plural(sm.activeDays, "day")} with watch data`} />}
            {sm.avgSteps !== null && <Mini label="Avg steps" value={sm.avgSteps.toLocaleString()} sub={`${plural(sm.stepDays, "day")} with step data`} />}
          </div>

          <Card className="p-4">
            <div className="mb-2 font-bold">Workout history</div>
            {history.length === 0 ? (
              <p className="py-4 text-center text-sm text-fg-muted">No workouts in this period.</p>
            ) : (
              <div className="space-y-1.5" data-testid="workout-history">
                {(showAll ? history : history.slice(0, 8)).map((w) => (
                  <div key={w.id}>
                    <div className="mb-0.5 mt-2 px-1 text-[11px] font-medium text-fg-subtle first:mt-0">{format(parseISO(w.logged_at), "EEE, MMM d · h:mm a")}</div>
                    <WorkoutLine w={w} units={units} bodyKg={w.body_kg} onClick={() => setDetail(w)} />
                  </div>
                ))}
                {history.length > 8 && (
                  <button className="w-full pt-2 text-center text-sm font-semibold text-primary" onClick={() => setShowAll((x) => !x)}>
                    {showAll ? "Show less" : `Show all ${history.length}`}
                  </button>
                )}
              </div>
            )}
          </Card>

          <Card className="divide-y divide-line overflow-hidden">
            <div className="px-4 py-3 font-bold">Daily targets</div>
            {[...d.series]
              .reverse()
              .filter((x) => x.adjustment > 0 || x.workouts > 0 || x.active_kcal !== null)
              .slice(0, 14)
              .map((x) => {
                const ws = byDate.get(x.date) ?? [];
                return (
                  <div key={x.date} className="space-y-1 px-4 py-3 text-sm">
                    <div className="font-semibold">{format(parseISO(x.date), "EEEE, MMMM d")}</div>
                    {ws.map((w) => (
                      <div key={w.id} className="text-xs text-fg-muted">
                        {activityEmoji(w.activity)} {[activityLabel(w.activity), fmtDistance(w.distance_km, units), fmtDuration(w.duration_min)].filter(Boolean).join(" · ")}
                      </div>
                    ))}
                    {x.active_kcal !== null && <div className="text-xs text-fg-muted">{Math.round(x.active_kcal).toLocaleString()} all-day active kcal</div>}
                    {x.base_calories !== null && (
                      <div className="grid grid-cols-2 gap-x-3 pt-1 text-xs tabular">
                        <span className="text-fg-muted">Base goal</span>
                        <span className="text-right">{x.base_calories.toLocaleString()} kcal</span>
                        <span className="text-fg-muted">Activity adjustment</span>
                        <span className={cn("text-right", x.adjustment > 0 && "font-semibold text-success")}>
                          {x.adjustment > 0 ? `+${x.adjustment.toLocaleString()}` : "+0"} kcal{x.adjustment_planned ? ` (${x.adjustment_planned} planned)` : ""}
                        </span>
                        <span className="text-fg-muted">Adjusted goal</span>
                        <span className="text-right font-semibold">{(x.adjusted_calories ?? x.base_calories).toLocaleString()} kcal</span>
                        <span className="text-fg-muted">Calories eaten</span>
                        <span className="text-right">{x.eaten !== null ? `${x.eaten.toLocaleString()} kcal` : "not logged"}</span>
                      </div>
                    )}
                  </div>
                );
              })}
          </Card>
          <Link href="/profile/integrations" className="block text-center text-sm font-semibold text-primary">
            Activity sources & adjustment settings
          </Link>
        </>
      )}
      <WorkoutDetailSheet w={detail} units={units} bodyKg={detail?.body_kg ?? null} onClose={() => setDetail(null)} />
    </div>
  );
}

export function ScoreTab() {
  const [days, setDays] = useState<"7" | "30" | "90" | "182" | "365">("30");
  const q = useQuery({ queryKey: ["health-score", "range", days], queryFn: () => api<{ days: DayScore[]; range: { score: number | null; days: number; components: Partial<Record<ComponentKey, number>> } }>(`/api/health-score?days=${days}`) });
  const d = q.data;
  const comps = Object.entries(d?.range.components ?? {}).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)) as Array<[ComponentKey, number]>;
  return (
    <div className="space-y-4">
      <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
        {([["7", "1W"], ["30", "1M"], ["90", "3M"], ["182", "6M"], ["365", "1Y"]] as const).map(([v, l]) => (
          <button key={v} onClick={() => setDays(v)} className={cn("shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold", days === v ? "bg-primary text-white" : "bg-muted text-fg-muted")}>
            {l}
          </button>
        ))}
      </div>
      {!d ? (
        <Skeleton className="h-64" />
      ) : (
        <>
          <Card className="p-4">
            <div className="flex items-baseline justify-between">
              <div className="font-bold">Average score</div>
              <div className="font-display text-2xl font-extrabold tabular">{d.range.score ?? "–"}</div>
            </div>
            <p className="text-xs text-fg-muted">{d.range.days} completed days scored. Days without logging or still in progress aren&apos;t counted.</p>
            <div className="mt-3">{d.days.some((x) => x.overall !== null && x.status === "complete") ? <ScoreChart data={d.days.map((x) => ({ date: x.date, value: x.status === "complete" ? x.overall : null }))} /> : <p className="py-8 text-center text-sm text-fg-muted">Not enough completed days yet.</p>}</div>
          </Card>
          {comps.length > 0 && (
            <Card className="space-y-3 p-4">
              <div className="font-bold">By area</div>
              {comps.map(([k, v], i) => (
                <div key={k}>
                  <div className="flex justify-between text-sm">
                    <span>
                      {COMPONENT_LABEL[k]} {i === 0 && <span className="text-xs text-success">· most consistent</span>}
                      {i === comps.length - 1 && comps.length > 1 && <span className="text-xs text-fg-muted">· room to grow</span>}
                    </span>
                    <span className="font-semibold tabular">{v}</span>
                  </div>
                  <ProgressBar className="mt-1" height={5} value={v / 100} />
                </div>
              ))}
            </Card>
          )}
          <Link href="/health-score" className="block text-center text-sm font-semibold text-primary">
            Today&apos;s breakdown & how it&apos;s calculated
          </Link>
        </>
      )}
    </div>
  );
}

function Mini({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card className="p-3.5">
      <div className="text-xs text-fg-muted">{label}</div>
      <div className="text-xl font-extrabold tabular">{value}</div>
      {sub && <div className="text-[11px] text-fg-subtle">{sub}</div>}
    </Card>
  );
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
