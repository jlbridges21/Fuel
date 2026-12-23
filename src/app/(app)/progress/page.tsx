"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Flame, RefreshCw, Sparkles, Target, TrendingDown, TrendingUp } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import { ActivityTab, ScoreTab } from "@/components/progress/activity-score-tabs";
import { MeasurementsSection } from "@/components/progress/measurements-section";
import { PhotosSection } from "@/components/progress/photos-section";
import { WeightAnalytics } from "@/components/progress/weight-analytics";
import { Button, Card, cn, PageHeader, Segmented, Skeleton } from "@/components/ui/primitives";
import { ProgressBar } from "@/components/ui/rings";
import { api, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { prettyDate } from "@/lib/dates";
import type { DayStat, Projection, RangeSummary } from "@/lib/nutrition/trends";

const DailyBarChart = dynamic(() => import("@/components/progress/charts").then((m) => m.DailyBarChart), { ssr: false, loading: () => <Skeleton className="h-[200px]" /> });

export interface ProgressResponse {
  start: string;
  end: string;
  today: string;
  days: DayStat[];
  summary: RangeSummary;
  goalDays: { met: number; assessed: number };
  weights: Array<{ date: string; weight_kg: number; trend: number }>;
  rawWeightCount: number;
  startWeight: number | null;
  targetWeight: number | null;
  projection: Projection;
  weekly: { enabled: boolean; weekStart: string; weeklyTarget: number; consumed: number; remaining: number; loggedDays: number; averageDaily: number | null; plannedToDate: number };
  streak: number;
  recommendation: { id: string; current_value: number; proposed_value: number; reason: string } | null;
}

function ProgressInner() {
  const params = useSearchParams();
  const me = useMe();
  const qc = useQueryClient();
  const [range, setRange] = useState<"7" | "30" | "90" | "all">("7");
  const initialTab = params.get("tab");
  const [tab, setTab] = useState<"nutrition" | "weight" | "activity" | "score">(
    initialTab === "exercise" || initialTab === "activity" ? "activity" : initialTab === "weight" || params.get("weigh") === "1" ? "weight" : initialTab === "score" ? "score" : "nutrition",
  );
  // The iPhone app keeps this tab open, so a link to one of its sections has to switch to it.
  useEffect(() => {
    if (initialTab) setTab(initialTab === "exercise" || initialTab === "activity" ? "activity" : initialTab === "weight" ? "weight" : initialTab === "score" ? "score" : "nutrition");
  }, [initialTab]);
  const [macro, setMacro] = useState<"calories" | "protein_g" | "carbs_g" | "fat_g">("calories");
  const p = useQuery({ queryKey: ["progress", range], queryFn: () => api<ProgressResponse>(`/api/progress?range=${range}`) });
  const units = me.data?.profile.units ?? "imperial";

  const d = p.data;
  const chartData = d?.days.map((x) => ({
    date: x.date,
    value: x.logged ? (macro === "calories" ? x.calories : x[macro]) : null,
    target: macro === "calories" ? x.target_calories : macro === "protein_g" ? x.target_protein : null,
  }));
  const colors = { calories: "var(--cal)", protein_g: "var(--protein)", carbs_g: "var(--carbs)", fat_g: "var(--fat)" };

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title="Progress"
        action={
          d && d.streak > 0 ? (
            <span className="flex items-center gap-1 rounded-full bg-card px-3 py-1.5 text-sm font-bold shadow-[var(--shadow)]">
              <Flame className="h-4 w-4 text-orange-500" /> {d.streak} day{d.streak === 1 ? "" : "s"}
            </span>
          ) : null
        }
      />
      <div className="space-y-4 px-4">
        <Segmented size="sm" value={tab} onChange={setTab} options={[{ value: "nutrition", label: "Nutrition" }, { value: "weight", label: "Weight" }, { value: "activity", label: "Activity" }, { value: "score", label: "Score" }]} />
        <Link href="/profile/goals" className="flex items-center justify-end gap-1 text-sm font-semibold text-primary">
          <Target className="h-4 w-4" />
          {tab === "nutrition" ? "Edit calorie & macro goals" : tab === "weight" ? "Change goal weight" : tab === "activity" ? "Edit activity goals" : "Goals & targets"}
          <ChevronRight className="h-4 w-4" />
        </Link>

        {tab === "nutrition" && (
          <>
            <Segmented size="sm" value={range} onChange={setRange} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }, { value: "all", label: "All" }]} />
            {d?.recommendation && <RecommendationCard rec={d.recommendation} onDone={() => qc.invalidateQueries({ queryKey: ["progress"] })} />}
            {p.isLoading ? (
              <Skeleton className="h-64" />
            ) : p.isError && !d ? (
              <Card className="p-4 text-sm text-fg-muted">{errorMessage(p.error)}</Card>
            ) : d ? (
              <>
                <Card className="p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <h2 className="font-bold">Daily {macro === "calories" ? "calories" : macro.replace("_g", "")}</h2>
                    <span className="text-xs text-fg-muted">
                      {d.summary.loggedDays} of {d.summary.days} days logged
                    </span>
                  </div>
                  <Segmented size="sm" className="mb-3" value={macro} onChange={setMacro} options={[{ value: "calories", label: "Cal" }, { value: "protein_g", label: "Protein" }, { value: "carbs_g", label: "Carbs" }, { value: "fat_g", label: "Fat" }]} />
                  {d.summary.loggedDays === 0 ? <p className="py-10 text-center text-sm text-fg-muted">No meals logged in this period yet.</p> : <DailyBarChart data={chartData!} color={colors[macro]} unit={macro === "calories" ? "cal" : "g"} />}
                  <p className="mt-1 text-[11px] text-fg-subtle">Days without logged food are left blank and excluded from averages.</p>
                </Card>

                <div className="grid grid-cols-2 gap-3">
                  <Stat label="Avg calories" value={fmtN(d.summary.avgCalories)} sub="per logged day" />
                  <Stat label="Avg protein" value={d.summary.avgProtein !== null ? `${Math.round(d.summary.avgProtein)}g` : "—"} sub={d.summary.proteinAdherence !== null ? `target hit ${Math.round(d.summary.proteinAdherence * 100)}% of days` : undefined} color="text-protein" />
                  <Stat label="Avg carbs" value={d.summary.avgCarbs !== null ? `${Math.round(d.summary.avgCarbs)}g` : "—"} color="text-carbs" />
                  <Stat label="Avg fat" value={d.summary.avgFat !== null ? `${Math.round(d.summary.avgFat)}g` : "—"} color="text-fat" />
                  <Stat label="Calorie goal met" value={d.goalDays.assessed ? `${d.goalDays.met} of ${d.goalDays.assessed}` : "—"} sub="completed days, goal-specific range" />
                  <Stat label="Avg water" value={d.summary.avgWater !== null ? (units === "imperial" ? `${Math.round(d.summary.avgWater / 29.57)} fl oz` : `${Math.round(d.summary.avgWater)} ml`) : "—"} color="text-water" />
                </div>

                {d.weekly.enabled && (
                  <Card className="space-y-2 p-4">
                    <div className="flex items-center justify-between">
                      <h2 className="font-bold">This week&apos;s budget</h2>
                      <span className="text-xs text-fg-muted">from {prettyDate(d.weekly.weekStart)}</span>
                    </div>
                    <div className="font-display text-2xl font-extrabold tabular">
                      {Math.round(d.weekly.consumed).toLocaleString()} <span className="text-base font-medium text-fg-muted">/ {Math.round(d.weekly.weeklyTarget).toLocaleString()} cal</span>
                    </div>
                    <ProgressBar value={d.weekly.weeklyTarget ? d.weekly.consumed / d.weekly.weeklyTarget : 0} />
                    <div className="grid grid-cols-2 gap-2 text-sm">
                      <div>
                        <div className="text-fg-muted">Remaining</div>
                        <div className="font-semibold tabular">{Math.round(d.weekly.remaining).toLocaleString()} cal</div>
                      </div>
                      <div>
                        <div className="text-fg-muted">Planned so far</div>
                        <div className="font-semibold tabular">{Math.round(d.weekly.plannedToDate).toLocaleString()} cal</div>
                      </div>
                    </div>
                    <p className="text-[11px] text-fg-subtle">Your daily targets don&apos;t change automatically — use this as a guide.</p>
                  </Card>
                )}
                <WeeklySummaryCard />
              </>
            ) : null}
          </>
        )}

        {tab === "weight" && (
          <>
            <WeightAnalytics />
            <MeasurementsSection units={units} />
            <PhotosSection />
          </>
        )}
        {tab === "activity" && <ActivityTab />}
        {tab === "score" && <ScoreTab />}
      </div>
    </div>
  );
}

function fmtN(v: number | null) {
  return v === null ? "—" : Math.round(v).toLocaleString();
}

function Stat({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <Card className="p-3.5">
      <div className="text-xs text-fg-muted">{label}</div>
      <div className={cn("mt-0.5 text-xl font-extrabold tabular", color)}>{value}</div>
      {sub && <div className="text-[11px] text-fg-subtle">{sub}</div>}
    </Card>
  );
}

function RecommendationCard({ rec, onDone }: { rec: NonNullable<ProgressResponse["recommendation"]>; onDone: () => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (action: "accept" | "dismiss") => {
    setBusy(action);
    try {
      await api(`/api/recommendations/${rec.id}`, { method: "POST", json: { action } });
      if (action === "accept") {
        toast.success("Calorie target updated");
        qc.invalidateQueries({ queryKey: ["me"] });
      }
      onDone();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(null);
  };
  const up = rec.proposed_value > rec.current_value;
  return (
    <Card className="space-y-3 border-primary/30 p-4">
      <div className="flex items-center gap-2 font-bold">
        {up ? <TrendingUp className="h-5 w-5 text-primary" /> : <TrendingDown className="h-5 w-5 text-primary" />} Suggested target update
      </div>
      <p className="text-sm text-fg-muted">{rec.reason}</p>
      <div className="flex items-center gap-3 text-sm">
        <span className="rounded-xl bg-muted px-3 py-1.5 tabular">{Math.round(rec.current_value)} cal</span>→
        <span className="rounded-xl bg-primary-soft px-3 py-1.5 font-semibold text-primary tabular dark:text-primary-bright">{Math.round(rec.proposed_value)} cal</span>
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={() => act("dismiss")} loading={busy === "dismiss"}>
          Not now
        </Button>
        <Button className="flex-1" onClick={() => act("accept")} loading={busy === "accept"}>
          Apply
        </Button>
      </div>
      <p className="text-[11px] text-fg-subtle">Suggestions are estimates based on your logged data, not medical advice.</p>
    </Card>
  );
}

function WeeklySummaryCard() {
  const qc = useQueryClient();
  const w = useQuery({
    queryKey: ["weekly-summary"],
    queryFn: () => api<{ summary: { week_start: string; narrative: string; ai_generated: boolean; stats: Record<string, unknown> } | null; reason?: string }>("/api/progress/weekly"),
    staleTime: 60 * 60_000,
  });
  const [refreshing, setRefreshing] = useState(false);
  if (w.isLoading) return <Skeleton className="h-28" />;
  const s = w.data?.summary;
  if (!s) return null;
  const stats = s.stats as { logged_days: number; avg_calories: number | null; avg_protein_g: number | null; protein_target_days: number };
  return (
    <Card className="space-y-2 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-bold">
          <Sparkles className="h-4 w-4 text-primary" /> Week of {prettyDate(s.week_start)}
        </div>
        <button
          aria-label="Refresh summary"
          className="rounded-full p-1.5 text-fg-subtle hover:bg-muted"
          onClick={async () => {
            setRefreshing(true);
            try {
              const res = await api("/api/progress/weekly", { method: "POST", json: { week: s.week_start } });
              qc.setQueryData(["weekly-summary"], res);
            } catch (e) {
              toast.error(errorMessage(e));
            }
            setRefreshing(false);
          }}
        >
          <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center text-sm">
        <div className="rounded-xl bg-muted py-2">
          <div className="font-bold tabular">{stats.logged_days}/7</div>
          <div className="text-[11px] text-fg-muted">days logged</div>
        </div>
        <div className="rounded-xl bg-muted py-2">
          <div className="font-bold tabular">{fmtN(stats.avg_calories)}</div>
          <div className="text-[11px] text-fg-muted">avg cal</div>
        </div>
        <div className="rounded-xl bg-muted py-2">
          <div className="font-bold tabular">{stats.avg_protein_g !== null ? `${Math.round(stats.avg_protein_g)}g` : "—"}</div>
          <div className="text-[11px] text-fg-muted">avg protein</div>
        </div>
      </div>
      <p className="whitespace-pre-line text-sm text-fg-muted">{s.narrative}</p>
    </Card>
  );
}

export default function ProgressPage() {
  return (
    <Suspense>
      <ProgressInner />
    </Suspense>
  );
}
