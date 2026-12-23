"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNowStrict } from "date-fns";
import { Activity as ActivityIcon, ChevronRight, RefreshCw, Scale, Watch, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { CompleteWorkout } from "@/components/health/global-sheets";
import { ActivityRow, DuplicateSheet, duplicateNeedingAttention, ManageActivitySheet, WorkoutActionsSheet } from "@/components/health/activity-ui";
import { SourcePromptSheet, useSourcePromptSeen } from "@/components/health/source-prompt";
import { SOURCE_NAME as SHORT_SOURCE_NAME, WorkoutDetailSheet } from "@/components/health/workout-detail";
import { openSheet } from "@/components/health/sheet-bus";
import { Button, Card, cn } from "@/components/ui/primitives";
import { ProgressRing } from "@/components/ui/rings";
import { Sheet } from "@/components/ui/sheet";
import { dedupeImports, freshness, missingFromPrimary, sameImportedSession, settingsForDate, type Adjustment } from "@/lib/activity/adjust";
import { ACTIVITY_LABEL, type Activity } from "@/lib/activity/exercise";
import { api, errorMessage } from "@/lib/client/api";
import { useRefreshNutrition, type DayResponse, type DuplicatePair, type MeResponse, type WorkoutRow } from "@/lib/client/hooks";
import { scoreLabel, type DayScore } from "@/lib/health-score";
import { displayWeightValue, weightUnitLabel } from "@/lib/nutrition/units";

const SOURCE_NAME = { apple_health: "Apple Health", garmin: "Garmin Connect", strava: "Strava", manual: "Manual" } as const;

/** Opens the installed Shortcut (iOS shows Shortcuts, then the user returns to Point & Eat). */
export function runShortcutUrl() {
  return "shortcuts://run-shortcut?name=" + encodeURIComponent("Point & Eat Health Sync");
}

export function ActivityCard({ me, day, date, today, adjustment }: { me: MeResponse; day: DayResponse; date: string; today: string; adjustment: Adjustment | null }) {
  const qc = useQueryClient();
  const refresh = useRefreshNutrition();
  const s = settingsForDate(me.activitySettings ?? [], date);
  const src = s.primary_source;
  const imported = src !== "manual" ? day.imported.find((r) => r.source === src) ?? null : null;
  const integ = day.integrations.find((i) => i.provider === src);
  const workouts = day.exercise.filter((w) => w.status !== "cancelled");
  // Wearable imports from a non-primary source would duplicate the primary's copy; hide them here.
  const manualWorkouts = workouts.filter((w) => w.source === "manual");
  // Other services' workouts (e.g. Strava alongside Garmin or Apple Health) get their own rows too,
  // unless they're another copy of a session already shown. The calories they add are unchanged:
  // that is still decided by the primary source in computeAdjustment.
  const primaryWorkouts = workouts.filter((w) => w.source === src);
  const otherImports = dedupeImports(workouts.filter((w) => w.source !== "manual" && w.source !== src && !w.excluded)).filter((w) => !primaryWorkouts.some((p) => !p.excluded && sameImportedSession(p, w)));
  const importedWorkouts = src === "manual" ? dedupeImports(workouts.filter((w) => w.source !== "manual" && !w.excluded)) : [...primaryWorkouts, ...otherImports].sort((a, b) => (a.logged_at < b.logged_at ? -1 : a.logged_at > b.logged_at ? 1 : 0));
  const [complete, setComplete] = useState<WorkoutRow | null>(null);
  const [detail, setDetail] = useState<WorkoutRow | null>(null);
  const [menu, setMenu] = useState<WorkoutRow | null>(null);
  const [manage, setManage] = useState(false);
  const [dup, setDup] = useState<DuplicatePair | null>(null);
  const [seenDup, setSeenDup] = useState<Set<string>>(() => new Set());
  // A duplicate that needs attention (pending, or merged and not yet shown) opens once per visit.
  const attention = duplicateNeedingAttention(day, seenDup);
  useEffect(() => {
    if (attention && !dup) setDup(attention); // eslint-disable-line react-hooks/set-state-in-effect -- opening a sheet in response to new server data
  }, [attention, dup]);
  // Another app has a workout the primary source doesn't, so it isn't in the goal: ask once per
  // workout whether to switch. Today only, because a new primary source applies from today.
  const adjusts = s.mode === "wearable" || s.mode === "manual";
  const missing = date === today && adjusts ? missingFromPrimary(workouts, src, integ?.status === "connected" && !integ.error ? integ.last_success_at : null) : [];
  const { seen: seenMissing, markSeen } = useSourcePromptSeen();
  const [askSource, setAskSource] = useState(false);
  const otherSheetOpen = Boolean(attention || dup || complete || detail || menu || manage);
  const sourcePromptOpen = !otherSheetOpen && (askSource || missing.some((w) => !seenMissing.has(w.id)));
  const closeSourcePrompt = () => {
    // Every import of the day, so switching doesn't immediately ask about the old source's workouts.
    markSeen(workouts.filter((w) => w.source !== "manual").map((w) => w.id));
    setAskSource(false);
  };
  const [syncing, setSyncing] = useState(false);
  const autoSynced = useRef(false);
  const stravaAutoSynced = useRef(false);
  const strava = day.integrations.find((i) => i.provider === "strava");
  const hasWearable = day.integrations.some((i) => i.status === "connected" || i.status === "pending");
  const isToday = date === today;
  const checkinOn = me.profile.preferences.workoutCheckin !== false;
  const showCheckin = isToday && checkinOn && !day.plan?.plan && !day.plan?.dismissed && workouts.length === 0;

  // Garmin: refresh automatically when the dashboard opens (server applies freshness limits).
  useEffect(() => {
    if (autoSynced.current || !isToday || src !== "garmin" || integ?.status !== "connected") return;
    autoSynced.current = true;
    api<{ synced?: boolean }>("/api/health/garmin/sync", { method: "POST", json: { auto: true } })
      .then((r) => r.synced && refresh())
      .catch(() => undefined);
  }, [isToday, src, integ?.status, refresh]);

  // Strava: webhooks deliver new workouts; opening the app also catches up (server limits frequency).
  useEffect(() => {
    if (stravaAutoSynced.current || !isToday || strava?.status !== "connected") return;
    stravaAutoSynced.current = true;
    api<{ synced?: boolean; records?: number }>("/api/strava/sync", { method: "POST", json: { auto: true } })
      .then((r) => r.synced && refresh())
      .catch(() => undefined);
  }, [isToday, strava?.status, refresh]);

  const syncNow = async () => {
    if (src === "apple_health") {
      window.location.href = runShortcutUrl();
      return;
    }
    setSyncing(true);
    try {
      await api(src === "strava" ? "/api/strava/sync" : "/api/health/garmin/sync", { method: "POST", json: { days: 3 } });
      refresh();
      toast.success(src === "strava" ? "Strava synced" : "Garmin synced");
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
          <Button variant="secondary" size="sm" className="whitespace-nowrap px-1" onClick={() => setPlan("rest")}>
            😌 Rest day
          </Button>
          <Button size="sm" className="whitespace-nowrap px-1" onClick={() => setPlan("workout")}>
            💪 Workout
          </Button>
          <Button variant="secondary" size="sm" className="whitespace-nowrap px-1" onClick={() => setPlan("unsure", true)}>
            Not sure
          </Button>
        </div>
        {imported && <p className="mt-2 text-xs text-fg-muted">{Math.round(imported.active_kcal ?? 0)} active kcal synced from {SOURCE_NAME[imported.source]}.</p>}
      </Card>
    );
  }

  const fresh = freshness(imported?.synced_at ?? null);
  const units = me.profile.units;
  const bodyKg = day.weights[0]?.weight_kg ?? (me.health?.starting_weight_kg ? Number(me.health.starting_weight_kg) : null);
  const dayHasData = Boolean(imported && (imported.active_kcal !== null || imported.steps !== null));
  const srcWorkouts = importedWorkouts.filter((w) => w.source === src);
  const lastSync = integ?.last_success_at ? `synced ${formatDistanceToNowStrict(new Date(integ.last_success_at))} ago` : null;
  const statusText =
    src === "manual"
      ? day.plan?.plan === "rest"
        ? "Rest day"
        : null
      : integ?.error
        ? "sync problem"
        : dayHasData || src === "strava"
          ? `${SOURCE_NAME[src]} · ${lastSync ?? "synced"}`
          : srcWorkouts.length
            ? `Workouts synced · Daily activity unavailable`
            : `${SOURCE_NAME[src]} · ${isToday ? "nothing synced for today yet" : "no data for this day"}`;
  // Visible rows: everything that counts (and planned), never a manual entry already represented by an import.
  const linked = (w: WorkoutRow) => Boolean(w.matched_entry_id && workouts.some((x) => x.id === w.matched_entry_id && !x.excluded));
  const shown = [...manualWorkouts.filter((w) => !w.excluded), ...importedWorkouts.filter((w) => !w.excluded)].filter((w) => !linked(w));
  const hiddenCount = workouts.filter((w) => w.excluded || linked(w)).length;
  const bonus = adjustment && adjustment.mode !== "fixed" ? adjustment : null;
  return (
    <Card className="p-4" data-testid="daily-activity">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-[19px] font-bold tracking-tight">Daily activity</div>
          {statusText && (
            <div className={cn("text-xs leading-snug", integ?.error ? "text-warning" : "text-fg-muted")} data-testid="activity-status">
              {statusText}
            </div>
          )}
        </div>
        {src !== "manual" && isToday && (
          <button onClick={syncNow} disabled={syncing} className="flex h-9 w-9 items-center justify-center rounded-full text-fg-subtle hover:bg-muted" aria-label="Sync now">
            <RefreshCw className={cn("h-4 w-4", syncing && "animate-spin")} />
          </button>
        )}
        <button onClick={() => setManage(true)} className="flex h-9 items-center gap-0.5 rounded-full px-2 text-[15px] font-semibold text-primary dark:text-primary-bright" data-testid="manage-activity-open">
          Manage <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {imported && (imported.active_kcal !== null || imported.steps !== null) && (
        <div className="mt-2 flex items-center gap-3 py-1.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-blue-500/10 text-blue-600 dark:bg-blue-400/15 dark:text-blue-400">
            <ActivityIcon className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold">All-day activity</span>
            <span className="block text-[13px] text-fg-muted tabular">
              {imported.steps !== null ? `${imported.steps.toLocaleString()} steps · ` : ""}
              {SOURCE_NAME[imported.source]}
            </span>
          </span>
          {imported.active_kcal !== null && (
            <span className={cn("shrink-0 text-right", fresh === "older" && isToday && "opacity-70")}>
              <span className="block text-[15px] font-semibold tabular">{Math.round(imported.active_kcal).toLocaleString()} kcal</span>
              <span className="block text-[11px] text-fg-subtle">Active</span>
            </span>
          )}
        </div>
      )}

      {shown.length > 0 && (
        <div className="mt-1 divide-y divide-line">
          {shown.map((w) => (
            <ActivityRow key={w.id} w={w} units={units} onOpen={() => (w.status === "planned" ? setComplete(w) : setDetail(w))} onMenu={() => setMenu(w)} />
          ))}
        </div>
      )}
      {hiddenCount > 0 && (
        <button onClick={() => setManage(true)} className="mt-1 text-xs text-fg-subtle">
          {hiddenCount} excluded or duplicate {hiddenCount === 1 ? "record" : "records"} · Manage
        </button>
      )}

      {bonus && (bonus.total > 0 || shown.length > 0 || dayHasData) && (
        <button onClick={() => openSheet({ kind: "adjustment" })} className="mt-2 flex w-full items-center justify-between border-t border-line pt-3 text-left text-sm" data-testid="activity-adjustment">
          <span className="text-fg-muted">
            Added to nutrition goal · {Math.round(bonus.detail.pct)}%{bonus.planned > 0 ? ` · ${bonus.planned.toLocaleString()} planned` : ""}
          </span>
          <span className="font-bold text-primary tabular dark:text-primary-bright">+{bonus.total.toLocaleString()} kcal</span>
        </button>
      )}

      {missing.length > 0 && (
        <button onClick={() => setAskSource(true)} className="mt-2 flex w-full items-center justify-between text-left text-xs text-fg-muted" data-testid="source-prompt-open">
          <span>
            {[...new Set(missing.map((w) => SHORT_SOURCE_NAME[w.source]))].join(" and ")} isn&apos;t your primary source, so its {missing.length === 1 ? "activity isn't" : "activities aren't"} added
          </span>
          <span className="shrink-0 pl-2 font-semibold text-primary dark:text-primary-bright">Change</span>
        </button>
      )}

      {shown.length === 0 && !dayHasData && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button size="sm" variant="secondary" onClick={() => openSheet({ kind: "workout", status: isToday ? "planned" : "completed" })}>
            {isToday ? "Plan workout" : "Add workout"}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => openSheet({ kind: "workout", status: "completed" })}>
            Log workout
          </Button>
        </div>
      )}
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

      <WorkoutActionsSheet
        w={menu}
        onClose={() => setMenu(null)}
        onDetails={(w) => (w.status === "planned" ? setComplete(w) : setDetail(w))}
        onReviewDuplicate={menu && day.duplicates.some((d) => d.manual_id === menu.id || d.imported_id === menu.id) ? (w) => setDup(day.duplicates.find((d) => d.manual_id === w.id || d.imported_id === w.id) ?? null) : undefined}
      />
      <WorkoutDetailSheet w={detail ? { ...detail, calories_source: detail.calories_source ?? null } : null} units={units} bodyKg={bodyKg} onClose={() => setDetail(null)} />
      <DuplicateSheet
        pair={dup}
        day={day}
        units={units}
        onClose={() => {
          if (dup) setSeenDup((s) => new Set(s).add(dup.id));
          setDup(null);
        }}
      />
      <SourcePromptSheet open={sourcePromptOpen} missing={missing} settings={s} units={units} onClose={closeSourcePrompt} />
      <ManageActivitySheet open={manage} onOpenChange={setManage} day={day} date={date} units={units} bodyKg={bodyKg} adjustment={adjustment} canSync={src !== "manual" && isToday} onSync={syncNow} syncing={syncing} imported={imported} />
      <Sheet open={Boolean(complete)} onOpenChange={(o) => !o && setComplete(null)} title={complete ? `${ACTIVITY_LABEL[complete.activity as Activity] ?? "Workout"}` : ""}>
        {complete && <CompleteWorkout w={complete} onDone={() => setComplete(null)} />}
      </Sheet>
    </Card>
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
          <div className="text-[15px] font-semibold">Point & Eat Health Score</div>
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
