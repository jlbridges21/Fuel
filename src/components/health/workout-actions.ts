"use client";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { activityLabel, SOURCE_NAME } from "@/components/health/workout-detail";
import { api, errorMessage } from "@/lib/client/api";
import { useRefreshNutrition, type DayResponse, type WorkoutRow } from "@/lib/client/hooks";
import { deleteWithUndo, restoreItem } from "@/lib/client/undo";

export function useWorkoutActions() {
  const refresh = useRefreshNutrition();
  const qc = useQueryClient();
  const patch = async (w: WorkoutRow, body: Record<string, unknown>) => {
    await api(`/api/exercise/${w.id}`, { method: "PATCH", json: body });
    refresh();
  };
  /**
   * Remove from Point & Eat. Imported workouts are excluded (a tombstone, so the next
   * sync doesn't bring them back; nothing is deleted at Garmin/Apple Health).
   * Manual ones are deleted; Undo brings back the very same row.
   */
  const remove = (w: Pick<WorkoutRow, "id" | "source" | "activity" | "local_date">) => {
    const manual = w.source === "manual";
    return deleteWithUndo({
      label: manual ? `${activityLabel(w.activity)} deleted` : `${activityLabel(w.activity)} removed from Point & Eat`,
      description: manual ? undefined : `Still in ${SOURCE_NAME[w.source]}. Restore it anytime from Manage.`,
      hide: () => {
        const edit = (fn: (rows: WorkoutRow[]) => WorkoutRow[]) => {
          void qc.cancelQueries({ queryKey: ["day", w.local_date] });
          qc.setQueryData<DayResponse>(["day", w.local_date], (d) => (d ? { ...d, exercise: fn(d.exercise) } : d));
        };
        const before = qc.getQueryData<DayResponse>(["day", w.local_date])?.exercise.find((r) => r.id === w.id);
        edit((rows) => (manual ? rows.filter((r) => r.id !== w.id) : rows.map((r) => (r.id === w.id ? { ...r, excluded: true } : r))));
        return () => edit((rows) => [...rows.filter((r) => r.id !== w.id), ...(before ? [before] : [])].sort((a, b) => a.logged_at.localeCompare(b.logged_at)));
      },
      remove: () => (manual ? api(`/api/exercise/${w.id}`, { method: "DELETE" }) : api(`/api/exercise/${w.id}`, { method: "PATCH", json: { excluded: true } })),
      restore: () => (manual ? restoreItem("exercise", w.id) : api(`/api/exercise/${w.id}`, { method: "PATCH", json: { excluded: false } })),
      settled: refresh,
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
