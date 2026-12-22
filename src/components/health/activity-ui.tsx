"use client";
import { format, parseISO } from "date-fns";
import { Activity as ActivityIcon, Check, ChevronDown, ChevronRight, Clock, CopyCheck, MoreHorizontal, RefreshCw, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { openSheet } from "@/components/health/sheet-bus";
import { activityEmoji, activityLabel, fmtDistance, fmtDuration, SOURCE_NAME, WorkoutDetailSheet } from "@/components/health/workout-detail";
import { Button, cn, Input } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import type { Adjustment } from "@/lib/activity/adjust";
import { api, errorMessage } from "@/lib/client/api";
import { useRefreshNutrition, type DayResponse, type DuplicatePair, type WorkoutRow } from "@/lib/client/hooks";

type Units = "imperial" | "metric";

/** Calories the source says were burned (override wins). Distinct from what's added to the goal. */
export const burned = (w: WorkoutRow) => w.override_kcal ?? w.calories;

// ---------------------------------------------------------------- actions (with Undo)

export function useWorkoutActions() {
  const refresh = useRefreshNutrition();
  const patch = async (w: WorkoutRow, body: Record<string, unknown>) => {
    await api(`/api/exercise/${w.id}`, { method: "PATCH", json: body });
    refresh();
  };
  /**
   * Remove from Point & Eat. Imported workouts are excluded (a tombstone, so the next
   * sync doesn't bring them back; nothing is deleted at Garmin/Apple Health).
   * Manual ones are hidden immediately and deleted once the Undo window passes.
   */
  const remove = async (w: WorkoutRow) => {
    try {
      await patch(w, { excluded: true });
    } catch (e) {
      return toast.error(errorMessage(e));
    }
    let undone = false;
    const finalize = () => {
      if (undone || w.source !== "manual") return;
      api(`/api/exercise/${w.id}`, { method: "DELETE" })
        .then(refresh)
        .catch(() => undefined);
    };
    toast(w.source === "manual" ? `${activityLabel(w.activity)} deleted` : `${activityLabel(w.activity)} removed from Point & Eat`, {
      description: w.source === "manual" ? undefined : `Still in ${SOURCE_NAME[w.source]}. Restore it anytime from Manage.`,
      duration: 6000,
      action: {
        label: "Undo",
        onClick: () => {
          undone = true;
          patch(w, { excluded: false }).catch((e) => toast.error(errorMessage(e)));
        },
      },
      onAutoClose: finalize,
      onDismiss: finalize,
    });
  };
  const restore = (w: WorkoutRow) => patch(w, { excluded: false }).then(() => toast.success("Workout restored"), (e) => toast.error(errorMessage(e)));
  const setStatus = (w: WorkoutRow, status: "completed" | "cancelled") =>
    patch(w, { status }).then(
      () => toast.success(status === "completed" ? "Marked complete" : "Plan cancelled"),
      (e) => toast.error(errorMessage(e)),
    );
  return { remove, restore, setStatus };
}

// ---------------------------------------------------------------- swipe row

/**
 * iOS-style swipe-left to reveal a red action. Vertical scrolling stays native
 * (touch-action: pan-y) and drags starting at the screen's left edge are ignored
 * so the system back gesture keeps working.
 */
export function SwipeRow({ children, actionLabel, onAction, disabled }: { children: ReactNode; actionLabel: string; onAction: () => void; disabled?: boolean }) {
  const [x, setX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const g = useRef<{ x0: number; y0: number; base: number; lock: "h" | "v" | null } | null>(null);
  const W = 88;
  const down = (e: ReactPointerEvent) => {
    if (disabled || e.clientX < 24) return;
    g.current = { x0: e.clientX, y0: e.clientY, base: x, lock: null };
  };
  const move = (e: ReactPointerEvent) => {
    const s = g.current;
    if (!s) return;
    const dx = e.clientX - s.x0;
    const dy = e.clientY - s.y0;
    if (!s.lock) {
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        s.lock = "h";
        setDragging(true);
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      } else if (Math.abs(dy) > 8) s.lock = "v";
    }
    if (s.lock === "h") setX(Math.max(-W - 24, Math.min(0, s.base + dx)));
  };
  const up = () => {
    const s = g.current;
    g.current = null;
    if (s?.lock === "h") setX((cur) => (cur < -W / 2 ? -W : 0));
    setDragging(false);
  };
  return (
    <div className="relative overflow-hidden rounded-2xl">
      <button
        aria-label={actionLabel}
        tabIndex={x === 0 ? -1 : 0}
        onClick={() => {
          setX(0);
          onAction();
        }}
        className={cn("absolute inset-y-0 right-0 flex w-[88px] flex-col items-center justify-center gap-0.5 bg-danger text-xs font-semibold text-white", x === 0 && !dragging && "invisible")}
      >
        <Trash2 className="h-5 w-5" />
        {actionLabel}
      </button>
      <div
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onClickCapture={(e) => {
          if (x !== 0) {
            e.stopPropagation();
            e.preventDefault();
            setX(0);
          }
        }}
        style={{ transform: `translateX(${x}px)`, touchAction: "pan-y" }}
        className={cn("relative bg-elevated", !dragging && "transition-transform duration-200 ease-out")}
      >
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- activity row

export function ActivityRow({ w, units, onOpen, onMenu, duplicateOf }: { w: WorkoutRow; units: Units; onOpen: () => void; onMenu: () => void; duplicateOf?: string | null }) {
  const { remove } = useWorkoutActions();
  const kcal = burned(w);
  const sub = [fmtDistance(w.distance_km, units), fmtDuration(w.duration_min), SOURCE_NAME[w.source]].filter(Boolean).join(" · ");
  return (
    <SwipeRow actionLabel={w.source === "manual" ? "Delete" : "Remove"} onAction={() => remove(w)} disabled={w.excluded}>
      <div className={cn("flex items-center gap-3 py-2.5", w.excluded && "opacity-55")} data-testid="activity-row">
        <button onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-xl", w.status === "planned" ? "border border-dashed border-primary/50 bg-primary-soft/50" : w.source === "strava" ? "bg-[#FC4C02]/10" : "bg-success/10")} aria-hidden>
            {activityEmoji(w.activity)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-1.5 text-[15px] font-semibold">
              {activityLabel(w.activity)}
              {w.status === "planned" && <span className="rounded-full bg-primary-soft px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary dark:text-primary-bright">Planned</span>}
              {w.excluded && <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-fg-muted">Excluded</span>}
            </span>
            <span className="block text-[13px] text-fg-muted tabular">{sub}</span>
            {duplicateOf && <span className="block text-[11px] text-fg-subtle">Counted once with {duplicateOf}</span>}
          </span>
          <span className="shrink-0 text-right">
            <span className="block text-[15px] font-semibold tabular">{kcal !== null ? `${Math.round(kcal).toLocaleString()} kcal` : "—"}</span>
            <span className="block text-[11px] text-fg-subtle">{w.status === "planned" ? "Planned" : kcal === null ? "Unknown" : w.calories_source === "estimate" ? "Estimated" : "Burned"}</span>
          </span>
        </button>
        <button onClick={onMenu} className="-mr-1 flex h-10 w-8 shrink-0 items-center justify-center rounded-lg text-fg-subtle hover:bg-muted" aria-label={`More actions for ${activityLabel(w.activity)}`}>
          <MoreHorizontal className="h-5 w-5" />
        </button>
      </div>
    </SwipeRow>
  );
}

// ---------------------------------------------------------------- three-dot action sheet

export function WorkoutActionsSheet({ w, onClose, onDetails, onReviewDuplicate }: { w: WorkoutRow | null; onClose: () => void; onDetails: (w: WorkoutRow) => void; onReviewDuplicate?: (w: WorkoutRow) => void }) {
  const { remove, restore, setStatus } = useWorkoutActions();
  const item = (label: string, icon: ReactNode, run: () => void, danger = false) => (
    <button
      key={label}
      onClick={() => {
        onClose();
        run();
      }}
      className={cn("flex w-full items-center gap-3 px-4 py-3.5 text-left text-[15px] font-medium", danger && "text-danger")}
    >
      {icon}
      {label}
    </button>
  );
  return (
    <Sheet open={Boolean(w)} onOpenChange={(o) => !o && onClose()} title={w ? activityLabel(w.activity) : ""} description={w ? format(parseISO(w.logged_at), "EEE, MMM d · h:mm a") : undefined}>
      {w && (
        <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
          {item(w.source === "manual" ? "Details & edit" : "Details & calories", <ChevronRight className="h-5 w-5 text-fg-subtle" />, () => onDetails(w))}
          {w.status === "planned" && item("Mark complete", <Check className="h-5 w-5 text-success" />, () => setStatus(w, "completed"))}
          {w.status === "planned" && item("Cancel plan", <Undo2 className="h-5 w-5 text-fg-subtle" />, () => setStatus(w, "cancelled"))}
          {onReviewDuplicate && item("Review duplicate", <CopyCheck className="h-5 w-5 text-primary" />, () => onReviewDuplicate(w))}
          {w.excluded
            ? item("Restore", <Undo2 className="h-5 w-5 text-primary" />, () => restore(w))
            : item(w.source === "manual" ? "Delete workout" : `Remove from Point & Eat (stays in ${SOURCE_NAME[w.source]})`, <Trash2 className="h-5 w-5" />, () => remove(w), true)}
        </div>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------- duplicate sheet

export function RecordCard({ w, label, recommended, units }: { w: WorkoutRow; label: string; recommended?: boolean; units: Units }) {
  const kcal = burned(w);
  return (
    <div className={cn("rounded-2xl border p-3.5", recommended ? "border-primary/60 bg-primary-soft/40" : "border-line")}>
      <div className="flex items-center justify-between text-sm text-fg-muted">
        {label}
        {recommended && <Check className="h-4 w-4 text-primary" aria-label="Recommended" />}
      </div>
      <div className="mt-0.5 text-base font-bold">
        {activityEmoji(w.activity)} {activityLabel(w.activity)}
      </div>
      <div className="text-sm tabular">{[kcal !== null ? `${Math.round(kcal).toLocaleString()} kcal` : null, fmtDuration(w.duration_min), fmtDistance(w.distance_km, units)].filter(Boolean).join(" · ")}</div>
      <div className="text-xs text-fg-subtle">{format(parseISO(w.logged_at), "h:mm a")}</div>
      {recommended && <div className="mt-1 text-xs font-semibold text-primary dark:text-primary-bright">Recommended</div>}
    </div>
  );
}

export function DuplicateSheet({ pair, day, units, onClose }: { pair: DuplicatePair | null; day: DayResponse | undefined; units: Units; onClose: () => void }) {
  const refresh = useRefreshNutrition();
  const [busy, setBusy] = useState(false);
  const manual = pair ? day?.exercise.find((w) => w.id === pair.manual_id) : undefined;
  const imported = pair ? day?.exercise.find((w) => w.id === pair.imported_id) : undefined;
  const act = async (action: "keep_imported" | "keep_manual" | "keep_both" | "ack", msg?: string) => {
    if (!pair) return;
    setBusy(true);
    try {
      await api(`/api/activity/duplicates/${pair.id}`, { method: "POST", json: { action } });
      refresh();
      if (msg) toast.success(msg);
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };
  const auto = pair?.status === "auto" && !pair.notified;
  const src = imported ? SOURCE_NAME[imported.source] : "";
  const title = auto ? "Duplicate calories removed" : pair?.status === "resolved" ? "Same workout?" : "Duplicate workout?";
  const desc = auto ? "We found two records of the same workout and counted it only once." : "These workouts appear to be the same activity.";
  return (
    <Sheet open={Boolean(pair && manual && imported)} onOpenChange={(o) => !o && (auto ? act("ack") : onClose())} title={title} description={desc}>
      {pair && manual && imported && (
        <div className="space-y-3" data-testid="duplicate-sheet">
          <RecordCard w={manual} label="Manual entry" units={units} recommended={pair.resolution === "keep_manual"} />
          <RecordCard w={imported} label={src} units={units} recommended={pair.resolution !== "keep_manual" && pair.resolution !== "keep_both"} />
          {auto ? (
            <>
              <Button className="w-full" onClick={() => act("ack")} disabled={busy}>
                Got it
              </Button>
              <button className="w-full py-1 text-sm font-semibold text-primary" onClick={() => act("keep_manual", "Using your manual entry")} disabled={busy}>
                Use manual entry instead
              </button>
              <button className="flex w-full items-center justify-center gap-1.5 py-1 text-sm text-fg-muted" onClick={() => act("keep_both", "Both workouts count")} disabled={busy}>
                <Undo2 className="h-4 w-4" /> Undo — they were separate workouts
              </button>
            </>
          ) : (
            <>
              <Button className="w-full" onClick={() => act("keep_imported", `Keeping ${src}`)} disabled={busy}>
                Keep {src}
              </Button>
              <button className="w-full py-1 text-sm font-semibold text-primary" onClick={() => act("keep_manual", "Keeping manual entry")} disabled={busy}>
                Keep manual entry
              </button>
              <button className="w-full py-1 text-sm text-fg-muted" onClick={() => act("keep_both", "Both workouts count")} disabled={busy}>
                Keep both workouts
              </button>
              <p className="text-center text-xs text-fg-subtle">Keep both only if these were separate sessions. Your watch&apos;s all-day total is never added on top either way.</p>
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}

/** First duplicate that needs the user's attention for this day (pending, or auto-merged and not yet shown). */
export function duplicateNeedingAttention(day: DayResponse | undefined, seen: Set<string>) {
  return day?.duplicates.find((d) => !seen.has(d.id) && (d.status === "pending" || (d.status === "auto" && !d.notified))) ?? null;
}

// ---------------------------------------------------------------- activity bonus (calorie pill sheet)

export function bonusFigures(a: Adjustment) {
  const d = a.detail;
  const burnedKcal = a.basis === "all_day" ? d.activeKcal : a.basis === "override" ? d.dayOverride : d.completedKcal;
  const baseline = a.basis === "all_day" ? d.baseline : a.basis === "workouts" ? d.allowance : 0;
  return { burnedKcal, baseline };
}

export function ActivityBonus({ a, onClose }: { a: Adjustment; onClose: () => void }) {
  const { burnedKcal, baseline } = bonusFigures(a);
  const row = (l: string, v: string, sub?: string) => (
    <div className="py-2">
      <div className="text-sm text-fg-muted">{l}</div>
      <div className="text-[17px] font-semibold tabular">{v}</div>
      {sub && <div className="text-xs text-fg-subtle">{sub}</div>}
    </div>
  );
  const basisSub = a.basis === "all_day" ? "All-day active calories from your watch" : a.basis === "workouts" ? "From your workouts" : a.basis === "override" ? "Entered by you for this day" : undefined;
  if (a.expired)
    return (
      <div className="space-y-2" data-testid="activity-bonus-sheet">
        <span className="mb-1 flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-fg-muted">
          <ActivityIcon className="h-6 w-6" />
        </span>
        <div className="text-2xl font-extrabold leading-tight tracking-tight">Activity bonus expired</div>
        <p className="text-sm text-fg-muted">
          This day&apos;s activity came from Strava. Strava only lets apps keep its data for 7 days, so Point & Eat can no longer show how much activity added to this day&apos;s goal.
        </p>
        <p className="text-sm text-fg-muted">
          Because of that, Point & Eat doesn&apos;t mark this day as over your goal. Food you logged stays in your history. To keep activity history permanently, use a Garmin or Apple Watch as your activity source when you have one.
        </p>
        <div className="my-2 border-t border-line" />
        {row("Base goal", a.base.calories.toLocaleString())}
        {a.total > 0 && row("Activity still on record", `+${a.total.toLocaleString()} kcal`, "Workouts you logged yourself")}
        <Button className="mt-2 w-full" onClick={onClose}>
          Done
        </Button>
        <Link href="/profile/integrations" onClick={onClose} className="block py-2 text-center text-sm font-semibold text-primary">
          Activity settings
        </Link>
      </div>
    );
  return (
    <div className="space-y-1" data-testid="activity-bonus-sheet">
      <span className="mb-1 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary dark:text-primary-bright">
        <ActivityIcon className="h-6 w-6" />
      </span>
      <div className="text-[40px] font-extrabold leading-tight tracking-tight text-primary tabular dark:text-primary-bright">+{a.total.toLocaleString()} kcal</div>
      <p className="text-sm text-fg-muted">{a.total > 0 ? "Your activity increased today's calorie allowance." : a.note ?? "No activity bonus today."}</p>
      <div className="my-2 border-t border-line" />
      {row("Base goal", a.base.calories.toLocaleString())}
      {a.mode !== "fixed" && row("Calories burned", burnedKcal === null || burnedKcal === undefined ? "—" : Math.round(burnedKcal).toLocaleString(), basisSub)}
      {a.planned > 0 && row("Planned exercise", `+${a.planned.toLocaleString()} kcal`, "Provisional until the workout is done")}
      {baseline > 0 && row("Already in your base goal", `− ${Math.round(baseline).toLocaleString()}`)}
      {row("Added back", `${Math.round(a.detail.pct)}%`)}
      {a.capped && row("Daily maximum", "Applied")}
      {(a.extraCarbs > 0 || a.extraFat > 0 || a.extraProtein > 0) && row("Extra macros", [a.extraProtein ? `+${a.extraProtein}g protein` : null, a.extraCarbs ? `+${a.extraCarbs}g carbs` : null, a.extraFat ? `+${a.extraFat}g fat` : null].filter(Boolean).join(" · "))}
      <div className="my-2 border-t border-line" />
      <div className="py-1">
        <div className="text-sm font-semibold">Today&apos;s goal</div>
        <div className="font-display text-2xl font-extrabold tabular">{a.adjusted.calories.toLocaleString()}</div>
      </div>
      <Button className="mt-2 w-full" onClick={onClose}>
        Done
      </Button>
      <Link href="/profile/integrations" onClick={onClose} className="block py-2 text-center text-sm font-semibold text-primary">
        Activity settings
      </Link>
    </div>
  );
}

// ---------------------------------------------------------------- manage sheet

export function ManageActivitySheet({
  open,
  onOpenChange,
  day,
  date,
  units,
  bodyKg,
  adjustment,
  canSync,
  onSync,
  syncing,
  imported: imp,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  day: DayResponse;
  date: string;
  units: Units;
  bodyKg: number | null;
  adjustment: Adjustment | null;
  canSync: boolean;
  onSync: () => void;
  syncing: boolean;
  imported: DayResponse["imported"][number] | null;
}) {
  const refresh = useRefreshNutrition();
  const { restore } = useWorkoutActions();
  const [menu, setMenu] = useState<WorkoutRow | null>(null);
  const [detail, setDetail] = useState<WorkoutRow | null>(null);
  const [dup, setDup] = useState<DuplicatePair | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [override, setOverride] = useState<string | null>(null);
  const list = day.exercise.filter((w) => w.status !== "cancelled");
  const linked = (w: WorkoutRow) => Boolean(w.matched_entry_id && list.some((x) => x.id === w.matched_entry_id && !x.excluded));
  const planned = list.filter((w) => w.status === "planned" && !w.excluded);
  const done = list.filter((w) => w.status === "completed" && !w.excluded && !linked(w));
  const hidden = list.filter((w) => w.excluded || linked(w));
  const pairFor = (w: WorkoutRow) => day.duplicates.find((d) => d.manual_id === w.id || d.imported_id === w.id) ?? null;
  const pending = day.duplicates.filter((d) => d.status === "pending");
  const counted = adjustment?.detail.workouts.filter((w) => w.status === "completed") ?? [];
  const saveOverride = async (v: number | null) => {
    try {
      await api("/api/activity/plan", { method: "PUT", json: { date, override_kcal: v } });
      setOverride(null);
      refresh();
      toast.success(v === null ? "Back to automatic" : "Activity calories set for this day");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const row = (w: WorkoutRow) => <ActivityRow key={w.id} w={w} units={units} onOpen={() => setDetail(w)} onMenu={() => setMenu(w)} />;

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange} title="Daily activity" description={format(parseISO(date), "EEEE, MMMM d")}>
        <div className="space-y-4" data-testid="manage-activity">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-2xl bg-muted p-3">
              <div className="text-xs text-fg-muted">Exercise calories</div>
              <div className="text-xl font-extrabold tabular">{adjustment ? Math.round(adjustment.detail.eligibleActual).toLocaleString() : "—"}</div>
              <div className="text-[11px] text-fg-subtle">{adjustment?.basis === "all_day" ? "all-day, from your watch" : counted.length ? `${counted.length} workout${counted.length > 1 ? "s" : ""}` : "eligible today"}</div>
            </div>
            <div className="rounded-2xl bg-primary-soft/60 p-3">
              <div className="text-xs text-fg-muted">Added to goal</div>
              <div className="text-xl font-extrabold text-primary tabular dark:text-primary-bright">+{(adjustment?.total ?? 0).toLocaleString()}</div>
              <div className="text-[11px] text-fg-subtle">{adjustment && adjustment.mode !== "fixed" ? `${Math.round(adjustment.detail.pct)}% added back${adjustment.planned ? ` · ${adjustment.planned} planned` : ""}` : "goals don't change"}</div>
            </div>
          </div>
          {imp && (imp.active_kcal !== null || imp.steps !== null) && (
            <div className="flex items-center gap-3 rounded-2xl bg-muted px-3 py-2.5 text-sm">
              <ActivityIcon className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
              <span className="flex-1 tabular">
                {imp.active_kcal !== null ? `${Math.round(imp.active_kcal).toLocaleString()} active kcal` : ""}
                {imp.active_kcal !== null && imp.steps !== null ? " · " : ""}
                {imp.steps !== null ? `${imp.steps.toLocaleString()} steps` : ""}
                <span className="block text-[11px] text-fg-subtle">All-day from {SOURCE_NAME[imp.source]}. Already includes your workouts; steps never add calories on their own.</span>
              </span>
            </div>
          )}

          {pending.length > 0 && (
            <button onClick={() => setDup(pending[0])} className="flex w-full items-center gap-3 rounded-2xl border border-warning/40 bg-warning/10 px-3 py-2.5 text-left text-sm font-semibold">
              <CopyCheck className="h-5 w-5 text-warning" />
              <span className="flex-1">{pending.length === 1 ? "1 possible duplicate to review" : `${pending.length} possible duplicates to review`}</span>
              <ChevronRight className="h-4 w-4 text-fg-subtle" />
            </button>
          )}

          {planned.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-fg-subtle">Planned</div>
              <div className="divide-y divide-line">{planned.map(row)}</div>
            </div>
          )}
          <div>
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-fg-subtle">Completed</div>
            {done.length ? <div className="divide-y divide-line">{done.map(row)}</div> : <p className="py-2 text-sm text-fg-muted">No workouts for this day.</p>}
          </div>

          {hidden.length > 0 && (
            <div>
              <button onClick={() => setShowHidden((s) => !s)} className="flex w-full items-center justify-between py-1 text-xs font-semibold uppercase tracking-wide text-fg-subtle" aria-expanded={showHidden}>
                Excluded & duplicates ({hidden.length}) <ChevronDown className={cn("h-4 w-4 transition", showHidden && "rotate-180")} />
              </button>
              {showHidden && (
                <div className="divide-y divide-line">
                  {hidden.map((w) => {
                    const p = pairFor(w);
                    const other = list.find((x) => x.id === w.matched_entry_id);
                    return (
                      <div key={w.id}>
                        <ActivityRow w={w} units={units} onOpen={() => setDetail(w)} onMenu={() => setMenu(w)} duplicateOf={other ? `${SOURCE_NAME[other.source]} ${activityLabel(other.activity).toLowerCase()}` : null} />
                        <div className="flex gap-3 pb-2 pl-14 text-sm font-semibold">
                          {w.excluded && (
                            <button className="text-primary" onClick={() => restore(w)}>
                              Restore
                            </button>
                          )}
                          {p && (
                            <button className="text-primary" onClick={() => setDup(p)}>
                              Change
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {adjustment && adjustment.mode !== "fixed" && (
            <div className="space-y-2 rounded-2xl bg-muted p-3">
              <div className="text-sm font-semibold">Set exercise calories for this day</div>
              <div className="flex gap-2">
                <Input inputMode="numeric" placeholder={String(Math.round(adjustment.detail.eligibleActual))} value={override ?? (adjustment.detail.dayOverride !== null ? String(Math.round(adjustment.detail.dayOverride)) : "")} onChange={(e) => setOverride(e.target.value.replace(/[^\d]/g, ""))} aria-label="Exercise calories for this day" />
                <Button disabled={!override} onClick={() => saveOverride(Number(override))}>
                  Save
                </Button>
              </div>
              {adjustment.detail.dayOverride !== null && (
                <button className="text-sm font-semibold text-primary" onClick={() => saveOverride(null)}>
                  Go back to automatic
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => openSheet({ kind: "workout", status: "completed" })}>
              Log workout
            </Button>
            <Button variant="secondary" onClick={() => openSheet({ kind: "workout", status: "planned" })}>
              <Clock className="h-4 w-4" /> Plan workout
            </Button>
          </div>
          {canSync && (
            <Button variant="ghost" className="w-full" onClick={onSync} loading={syncing}>
              <RefreshCw className="h-4 w-4" /> Sync now
            </Button>
          )}
          <Link href="/progress?tab=activity" onClick={() => onOpenChange(false)} className="block text-center text-sm font-semibold text-primary">
            View activity history
          </Link>
        </div>
      </Sheet>
      <WorkoutActionsSheet w={menu} onClose={() => setMenu(null)} onDetails={setDetail} onReviewDuplicate={menu && pairFor(menu) ? (w) => setDup(pairFor(w)) : undefined} />
      <WorkoutDetailSheet w={detail} units={units} bodyKg={bodyKg} onClose={() => setDetail(null)} />
      <DuplicateSheet pair={dup} day={day} units={units} onClose={() => setDup(null)} />
    </>
  );
}

