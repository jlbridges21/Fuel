"use client";
import { useQuery } from "@tanstack/react-query";
import { History, RotateCcw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Sheet } from "@/components/ui/sheet";
import { Button, EmptyState, Skeleton, Tag } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { GOAL_HISTORY_RESTORABLE, type GoalHistoryEntry, type GoalSnapshot } from "@/lib/nutrition/goal-snapshot";
import { ACTIVITY_INFO, GOAL_INFO, type ActivityLevel, type Goal } from "@/lib/nutrition/targets";
import { formatWater, formatWeight, type UnitSystem } from "@/lib/nutrition/units";

const REASON: Record<GoalHistoryEntry["reason"], string> = {
  saved: "Saved",
  restored: "Restored",
  recommendation: "Recommendation",
  previous: "Earlier targets",
};
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const GOAL_HISTORY_KEY = ["goal-history"] as const;

export function GoalHistorySheet({
  open,
  onOpenChange,
  units,
  onRestored,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  units: UnitSystem;
  onRestored: () => Promise<void> | void;
}) {
  const [restoring, setRestoring] = useState<string | null>(null);
  const q = useQuery({
    queryKey: GOAL_HISTORY_KEY,
    queryFn: () => api<{ history: GoalHistoryEntry[] }>("/api/goals/history"),
    enabled: open,
  });
  const history = q.data?.history ?? [];

  const restore = async (e: GoalHistoryEntry) => {
    setRestoring(e.id);
    try {
      await api(`/api/goals/history/${e.id}`, { method: "POST" });
      await onRestored();
      toast.success("Targets restored — your previous version is saved in history");
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setRestoring(null);
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Targets history"
      description={`Your current targets and the last ${GOAL_HISTORY_RESTORABLE} versions. Restoring applies from today.`}
    >
      {q.isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : q.isError && !q.data ? (
        <p className="text-sm text-danger">{errorMessage(q.error)}</p>
      ) : history.length === 0 ? (
        <EmptyState icon={<History className="h-6 w-6" />} title="No history yet" body="Each time you save your targets, the version is kept here so you can restore it." />
      ) : (
        <ul className="space-y-2.5" aria-label="Previous targets">
          {history.map((e, i) => (
            <li key={e.id} className="rounded-2xl border border-line bg-bg p-3.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <div className="min-w-0 text-xs text-fg-muted">
                  {formatWhen(e.created_at)} · {REASON[e.reason]}
                </div>
                {i === 0 ? (
                  <Tag tone="primary">Current</Tag>
                ) : (
                  <Button size="sm" variant="secondary" onClick={() => restore(e)} loading={restoring === e.id} disabled={restoring !== null} aria-label={`Restore targets from ${formatWhen(e.created_at)}`}>
                    {restoring !== e.id && <RotateCcw className="h-4 w-4" />} Restore
                  </Button>
                )}
              </div>
              <Summary s={e.snapshot} units={units} />
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

function Summary({ s, units }: { s: GoalSnapshot; units: UnitSystem }) {
  const r = Math.round;
  const details: string[] = [];
  if (s.goal) details.push(GOAL_INFO[s.goal as Goal]?.label ?? s.goal);
  if (s.activity_level) details.push(ACTIVITY_INFO[s.activity_level as ActivityLevel]?.label ?? s.activity_level);
  if (s.target_weight_kg) details.push(`Target ${formatWeight(s.target_weight_kg, units)}`);
  const extras: string[] = [];
  if (s.fiber_g != null) extras.push(`Fiber ${r(s.fiber_g)} g`);
  if (s.water_ml != null) extras.push(`Water ${formatWater(s.water_ml, units)}`);
  const limits = [
    s.sugar_max_g != null && `Sugar ≤${r(s.sugar_max_g)} g`,
    s.sat_fat_max_g != null && `Sat. fat ≤${r(s.sat_fat_max_g)} g`,
    s.sodium_max_mg != null && `Sodium ≤${r(s.sodium_max_mg)} mg`,
    s.cholesterol_max_mg != null && `Cholesterol ≤${r(s.cholesterol_max_mg)} mg`,
  ].filter(Boolean) as string[];
  const days = Object.entries(s.day_overrides ?? {}).filter(([, o]) => o && Object.values(o).some((v) => v != null));
  const advanced = [
    days.length > 0 && `By-day targets: ${days.map(([d, o]) => `${DAYS[Number(d)]}${o?.calories != null ? ` ${r(o.calories)}` : ""}`).join(", ")}`,
    s.weekly_budget_enabled && "Weekly budget on",
    s.exercise_adjust_enabled && "Exercise calories on",
    !s.adaptive_recommendations && "Adaptive recommendations off",
  ].filter(Boolean) as string[];

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <span className="text-lg font-bold tabular-nums">{r(s.calories).toLocaleString()} cal</span>
        <span className="text-sm tabular-nums text-fg-muted">
          P {r(s.protein_g)} g · C {r(s.carbs_g)} g · F {r(s.fat_g)} g
        </span>
      </div>
      {details.length > 0 && <p className="text-xs text-fg-muted">{details.join(" · ")}</p>}
      {extras.length > 0 && <p className="text-xs text-fg-muted">{extras.join(" · ")}</p>}
      {limits.length > 0 && <p className="text-xs text-fg-subtle">Limits: {limits.join(" · ")}</p>}
      {advanced.length > 0 && <p className="text-xs text-fg-subtle">{advanced.join(" · ")}</p>}
    </div>
  );
}

function formatWhen(iso: string) {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), hour: "numeric", minute: "2-digit" });
}
