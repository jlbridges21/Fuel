"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNowStrict } from "date-fns";
import { Activity as ActivityIcon, ChevronRight, Footprints, RefreshCw, Scale, Watch, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ACTIVITY_EMOJI, CompleteWorkout } from "@/components/health/global-sheets";
import { openSheet } from "@/components/health/sheet-bus";
import { Button, Card, cn, Tag } from "@/components/ui/primitives";
import { ProgressRing } from "@/components/ui/rings";
import { Sheet } from "@/components/ui/sheet";
import { freshness, settingsForDate, type Adjustment } from "@/lib/activity/adjust";
import { ACTIVITY_LABEL, type Activity } from "@/lib/activity/exercise";
import { api, errorMessage } from "@/lib/client/api";
import { useRefreshNutrition, type DayResponse, type MeResponse, type WorkoutRow } from "@/lib/client/hooks";
import { scoreLabel, type DayScore } from "@/lib/health-score";
import { displayWeightValue, weightUnitLabel } from "@/lib/nutrition/units";

const SOURCE_NAME = { apple_health: "Apple Health", garmin: "Garmin Connect", manual: "Manual" } as const;

/** Opens the installed Shortcut (iOS shows Shortcuts, then the user returns to Fuel). */
export function runShortcutUrl() {
  return "shortcuts://run-shortcut?name=" + encodeURIComponent("Fuel Health Sync");
}

export function ActivityCard({ me, day, date, today, adjustment }: { me: MeResponse; day: DayResponse; date: string; today: string; adjustment: Adjustment | null }) {
  const qc = useQueryClient();
  const refresh = useRefreshNutrition();
  const s = settingsForDate(me.activitySettings ?? [], date);
  const src = s.primary_source;
  const imported = src !== "manual" ? day.imported.find((r) => r.source === src) ?? null : null;
  const integ = day.integrations.find((i) => i.provider === src);
  const workouts = day.exercise.filter((w) => w.status !== "cancelled");
  const manualWorkouts = workouts.filter((w) => w.source === "manual" && !w.matched_entry_id);
  const importedWorkouts = workouts.filter((w) => w.source !== "manual");
  const [complete, setComplete] = useState<WorkoutRow | null>(null);
  const [syncing, setSyncing] = useState(false);
  const autoSynced = useRef(false);
  const hasWearable = day.integrations.some((i) => i.status === "connected" || i.status === "pending");
  const isToday = date === today;
  const checkinOn = me.profile.preferences.workoutCheckin !== false;
  const showCheckin = isToday && checkinOn && !day.plan?.plan && !day.plan?.dismissed && manualWorkouts.length === 0;

  // Garmin: refresh automatically when the dashboard opens (server applies freshness limits).
  useEffect(() => {
    if (autoSynced.current || !isToday || src !== "garmin" || integ?.status !== "connected") return;
    autoSynced.current = true;
    api<{ synced?: boolean }>("/api/health/garmin/sync", { method: "POST", json: { auto: true } })
      .then((r) => r.synced && refresh())
      .catch(() => undefined);
  }, [isToday, src, integ?.status, refresh]);

  const syncNow = async () => {
    if (src === "apple_health") {
      window.location.href = runShortcutUrl();
      return;
    }
    setSyncing(true);
    try {
      await api("/api/health/garmin/sync", { method: "POST", json: { days: 3 } });
      refresh();
      toast.success("Garmin synced");
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setSyncing(false);
  };

  const setPlan = async (plan: "rest" | "workout" | "unsure" | null, dismissed?: boolean) => {
    try {
      await api("/api/activity/plan", { method: "PUT", json: { date, plan, dismissed } });
      qc.invalidateQueries({ queryKey: ["day"] });
      if (plan === "workout") openSheet({ kind: "workout", status: "planned" });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  if (showCheckin) {
    return (
      <Card className="relative p-4">
        <button className="absolute right-2 top-2 rounded-full p-2 text-fg-subtle hover:bg-muted" aria-label="Dismiss check-in" onClick={() => setPlan(null, true)}>
          <X className="h-4 w-4" />
        </button>
        <div className="mb-3 flex items-center gap-2">
          <ActivityIcon className="h-5 w-5 text-primary" />
          <span className="font-semibold">What&apos;s your activity plan today?</span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Button variant="secondary" size="sm" onClick={() => setPlan("rest")}>
            😌 Rest day
          </Button>
          <Button size="sm" onClick={() => setPlan("workout")}>
            💪 Workout
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setPlan("unsure", true)}>
            Not sure
          </Button>
        </div>
        {imported && <p className="mt-2 text-xs text-fg-muted">{Math.round(imported.active_kcal ?? 0)} active kcal synced from {SOURCE_NAME[imported.source]}.</p>}
      </Card>
    );
  }

  const fresh = freshness(imported?.synced_at ?? null);
  return (
    <Card className="p-4">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-success/10 text-success">
          <ActivityIcon className="h-5 w-5" />
        </span>
        <Link href="/progress?tab=activity" className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold">Daily activity</div>
          <div className="truncate text-xs text-fg-muted">
            {src !== "manual" ? (
              <>
                {SOURCE_NAME[src]} ·{" "}
                {integ?.error ? <span className="text-warning">sync problem</span> : imported ? `synced ${formatDistanceToNowStrict(new Date(imported.synced_at))} ago` : isToday ? "no data synced yet today" : "no data for this day"}
              </>
            ) : day.plan?.plan === "rest" ? (
              "Rest day"
            ) : (
              "Manual tracking"
            )}
          </div>
        </Link>
        {src !== "manual" && isToday && (
          <Button size="sm" variant="secondary" onClick={syncNow} loading={syncing} aria-label="Sync now">
            <RefreshCw className="h-4 w-4" /> Sync
          </Button>
        )}
      </div>

      {imported && (
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <Stat value={imported.active_kcal === null ? "—" : Math.round(imported.active_kcal).toLocaleString()} label="active kcal" faded={fresh === "older" && isToday} />
          <Stat value={imported.steps === null ? "—" : imported.steps.toLocaleString()} label="steps" icon={<Footprints className="h-3 w-3" />} />
          <Stat value={imported.exercise_min === null ? "—" : `${Math.round(imported.exercise_min)}`} label="exercise min" />
        </div>
      )}

      {[...manualWorkouts, ...importedWorkouts].length > 0 && (
        <div className="mt-3 space-y-1.5">
          {[...manualWorkouts, ...importedWorkouts].map((w) => (
            <div key={w.id} className="flex items-center gap-2 rounded-xl bg-muted px-3 py-2 text-sm">
              <span aria-hidden>{ACTIVITY_EMOJI[w.activity as Activity] ?? "✨"}</span>
              <span className="min-w-0 flex-1 truncate">
                {ACTIVITY_LABEL[w.activity as Activity] ?? w.activity}
                {w.distance_km ? ` · ${(me.profile.units === "imperial" ? w.distance_km / 1.609344 : w.distance_km).toFixed(1)} ${me.profile.units === "imperial" ? "mi" : "km"}` : ""}
                {w.duration_min ? ` · ${Math.round(w.duration_min)} min` : ""}
                {w.calories !== null ? ` · ≈${Math.round(w.calories)} kcal` : ""}
              </span>
              {w.status === "planned" ? (
                <button onClick={() => setComplete(w)} className="rounded-full bg-primary px-2.5 py-1 text-xs font-semibold text-white">
                  Done?
                </button>
              ) : (
                <Tag tone={w.source === "manual" ? "success" : "primary"}>{w.source === "manual" ? "done" : SOURCE_NAME[w.source]}</Tag>
              )}
            </div>
          ))}
        </div>
      )}

      {adjustment && adjustment.mode !== "fixed" && adjustment.total > 0 && (
        <button onClick={() => openSheet({ kind: "adjustment" })} className="mt-3 flex w-full items-center justify-between rounded-xl border border-success/30 bg-success/5 px-3 py-2 text-left text-sm">
          <span>
            Goal {adjustment.base.calories.toLocaleString()} <b className="text-success">+{adjustment.total}</b> = <b>{adjustment.adjusted.calories.toLocaleString()} kcal</b>
            {adjustment.provisional && <span className="text-fg-muted"> (incl. planned)</span>}
          </span>
          <ChevronRight className="h-4 w-4 text-fg-subtle" />
        </button>
      )}

      <div className="mt-3 flex gap-2">
        <Button size="sm" variant="secondary" className="flex-1" onClick={() => openSheet({ kind: "workout", status: isToday ? "planned" : "completed" })}>
          {isToday ? "Plan workout" : "Add workout"}
        </Button>
        <Button size="sm" variant="secondary" className="flex-1" onClick={() => openSheet({ kind: "workout", status: "completed" })}>
          Log workout
        </Button>
      </div>
      {!hasWearable && me.profile.preferences.connectCardDismissed !== true && (
        <div className="mt-3 flex items-center gap-2 text-xs text-fg-muted">
          <Watch className="h-4 w-4" />
          <Link href="/profile/integrations" className="flex-1 font-semibold text-primary">
            Connect your watch (optional)
          </Link>
          <button
            aria-label="Hide"
            onClick={async () => {
              await api("/api/me", { method: "PATCH", json: { preferences: { connectCardDismissed: true } } }).catch(() => undefined);
              qc.invalidateQueries({ queryKey: ["me"] });
            }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <Sheet open={Boolean(complete)} onOpenChange={(o) => !o && setComplete(null)} title={complete ? `${ACTIVITY_LABEL[complete.activity as Activity] ?? "Workout"}` : ""}>
        {complete && <CompleteWorkout w={complete} onDone={() => setComplete(null)} />}
      </Sheet>
    </Card>
  );
}

function Stat({ value, label, icon, faded }: { value: string; label: string; icon?: React.ReactNode; faded?: boolean }) {
  return (
    <div className={cn("rounded-xl bg-muted py-2", faded && "opacity-70")}>
      <div className="text-base font-bold tabular">{value}</div>
      <div className="flex items-center justify-center gap-1 text-[11px] text-fg-muted">
        {icon}
        {label}
      </div>
    </div>
  );
}

export function HealthScoreCard() {
  const q = useQuery({ queryKey: ["health-score", "home"], queryFn: () => api<{ today: DayScore | null; week: { score: number | null; days: number } }>("/api/health-score?days=7"), staleTime: 60_000 });
  const t = q.data?.today;
  const score = t?.overall ?? null;
  const pendingParts = t?.components.filter((c) => c.status === "pending").length ?? 0;
  return (
    <Link href="/health-score" className="block">
      <Card className="flex items-center gap-4 p-4">
        <ProgressRing value={(score ?? 0) / 100} size={64} stroke={7} color="var(--primary)" label={`Health Score ${score ?? "not available"}`}>
          <span className="text-lg font-extrabold tabular">{score ?? "–"}</span>
        </ProgressRing>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold">Fuel Health Score</div>
          <div className="text-sm text-fg-muted">{q.isLoading ? "Calculating…" : t?.status === "in_progress" && score === null ? "Today's score is still developing" : scoreLabel(score)}</div>
          <div className="text-xs text-fg-subtle">
            {t?.status === "in_progress" ? `In progress${pendingParts ? ` · ${pendingParts} areas still open` : ""}` : ""}
            {q.data?.week.score !== null && q.data?.week.score !== undefined ? `${t?.status === "in_progress" ? " · " : ""}7-day avg ${q.data.week.score}` : ""}
          </div>
        </div>
        <ChevronRight className="h-5 w-5 text-fg-subtle" />
      </Card>
    </Link>
  );
}

export function WeightCard({ me, day }: { me: MeResponse; day: DayResponse }) {
  const units = me.profile.units;
  const [a, b] = day.weights;
  const target = me.health?.target_weight_kg ? Number(me.health.target_weight_kg) : null;
  return (
    <Card className="flex items-center gap-3 p-4">
      <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary-soft text-primary dark:text-primary-bright">
        <Scale className="h-5 w-5" />
      </span>
      <Link href="/progress?tab=weight" className="min-w-0 flex-1">
        <div className="text-[15px] font-semibold">Weight</div>
        <div className="text-xs text-fg-muted tabular">
          {a ? `${displayWeightValue(a.weight_kg, units).toFixed(1)} ${weightUnitLabel(units)}` : "No weigh-ins yet"}
          {a && b ? ` · ${a.weight_kg - b.weight_kg >= 0 ? "+" : "−"}${Math.abs(displayWeightValue(a.weight_kg - b.weight_kg, units)).toFixed(1)} since last` : ""}
          {target ? ` · goal ${displayWeightValue(target, units).toFixed(0)}` : ""}
        </div>
      </Link>
      <Button size="sm" onClick={() => openSheet({ kind: "weigh" })}>
        Weigh in
      </Button>
    </Card>
  );
}
