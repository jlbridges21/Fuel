"use client";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { openSheet } from "@/components/health/sheet-bus";
import { Button, Card, cn, Segmented, Skeleton } from "@/components/ui/primitives";
import { ProgressBar } from "@/components/ui/rings";
import { api } from "@/lib/client/api";
import { COMPONENT_LABEL, type ComponentKey, type DayScore } from "@/lib/health-score";

const DailyBarChart = dynamic(() => import("./charts").then((m) => m.DailyBarChart), { ssr: false, loading: () => <Skeleton className="h-[200px]" /> });
const ScoreChart = dynamic(() => import("./charts").then((m) => m.ScoreChart), { ssr: false, loading: () => <Skeleton className="h-[200px]" /> });

interface ActivityHistory {
  series: Array<{ date: string; active_kcal: number | null; steps: number | null; exercise_min: number | null; workouts: number; workout_kcal: number; adjustment: number; base_calories: number | null; adjusted_calories: number | null; source: string | null }>;
  summary: { avgActive: number | null; avgSteps: number | null; workouts: number; workoutDays: number; daysAdjusted: number; avgAdjustment: number | null };
}

export function ActivityTab() {
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const [metric, setMetric] = useState<"active" | "steps" | "workout">("active");
  const q = useQuery({ queryKey: ["activity-history", days], queryFn: () => api<ActivityHistory>(`/api/activity/history?days=${days}`) });
  const d = q.data;
  const data = (d?.series ?? []).map((x) => ({ date: x.date, value: metric === "active" ? x.active_kcal : metric === "steps" ? x.steps : x.workout_kcal || null, target: null }));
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
      {!d ? (
        <Skeleton className="h-64" />
      ) : (
        <>
          <Card className="p-4">
            <Segmented size="sm" className="mb-3" value={metric} onChange={setMetric} options={[{ value: "active", label: "Active kcal" }, { value: "steps", label: "Steps" }, { value: "workout", label: "Workouts" }]} />
            {data.some((x) => x.value !== null) ? <DailyBarChart data={data} color="var(--success)" unit={metric === "steps" ? "steps" : "kcal"} /> : <p className="py-10 text-center text-sm text-fg-muted">No activity data in this period.</p>}
          </Card>
          <div className="grid grid-cols-2 gap-3">
            <Mini label="Avg active kcal" value={d.summary.avgActive?.toLocaleString() ?? "—"} sub="days with synced data" />
            <Mini label="Avg steps" value={d.summary.avgSteps?.toLocaleString() ?? "—"} />
            <Mini label="Workouts" value={`${d.summary.workouts}`} sub={`${d.summary.workoutDays} days`} />
            <Mini label="Goal adjustments" value={d.summary.avgAdjustment ? `+${d.summary.avgAdjustment}` : "—"} sub={`avg on ${d.summary.daysAdjusted} days`} />
          </div>
          <Card className="divide-y divide-line overflow-hidden">
            <div className="px-4 py-3 font-bold">Daily targets</div>
            {[...d.series].reverse().filter((x) => x.adjustment > 0 || x.workouts > 0 || x.active_kcal !== null).slice(0, 14).map((x) => (
              <div key={x.date} className="flex items-center justify-between px-4 py-2.5 text-sm">
                <span>{x.date}</span>
                <span className="text-fg-muted tabular">
                  {x.active_kcal !== null ? `${Math.round(x.active_kcal)} active · ` : ""}
                  {x.workouts ? `${x.workouts} workout${x.workouts > 1 ? "s" : ""} · ` : ""}
                  {x.base_calories !== null ? `${x.base_calories.toLocaleString()}${x.adjustment ? ` + ${x.adjustment}` : ""} kcal` : ""}
                </span>
              </div>
            ))}
          </Card>
          <Link href="/profile/integrations" className="block text-center text-sm font-semibold text-primary">
            Activity sources & adjustment settings
          </Link>
        </>
      )}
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
              <div className="text-2xl font-extrabold tabular">{d.range.score ?? "–"}</div>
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
