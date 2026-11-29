"use client";
import { addDays, format, parseISO } from "date-fns";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button, cn } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, ApiError, errorMessage } from "@/lib/client/api";
import { useRefreshRun, type RunWorkout } from "@/lib/client/run";

/**
 * Move a workout to another day (or swap with that day's run). The server
 * validates recovery spacing; conflicts are explained with a suggested day.
 */
export function MoveSheet({ workout, open, onOpenChange, today, planEnd }: { workout: RunWorkout; open: boolean; onOpenChange: (o: boolean) => void; today: string; planEnd?: string }) {
  const refresh = useRefreshRun();
  const [busy, setBusy] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ message: string; alternative: string | null; date: string; occupied?: boolean } | null>(null);
  const days = useMemo(() => {
    const out: string[] = [];
    const start = parseISO(workout.scheduled_date < today ? today : workout.scheduled_date);
    for (let k = -3; k <= 6; k++) {
      const d = format(addDays(start, k), "yyyy-MM-dd");
      if (d < today || (planEnd && d > planEnd) || d === workout.scheduled_date) continue;
      out.push(d);
    }
    return out;
  }, [workout.scheduled_date, today, planEnd]);

  const move = async (date: string, swap = false) => {
    setBusy(date);
    setConflict(null);
    try {
      await api(`/api/run/workouts/${workout.id}`, { method: "PATCH", json: { action: "move", to_date: date, swap } });
      toast.success(swap ? "Workouts swapped" : `Moved to ${format(parseISO(date), "EEE, MMM d")}`, { description: "You can undo this in Plan changes." });
      refresh();
      onOpenChange(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setConflict({ message: e.message, alternative: (e.data?.alternative as string | null) ?? null, date, occupied: e.code === "occupied" });
      else toast.error(errorMessage(e));
    }
    setBusy(null);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={`Move ${workout.title}`} description="Pick a new day. Fuel Run checks that hard sessions keep enough recovery between them.">
      <div className="grid grid-cols-3 gap-2 pb-2">
        {days.map((d) => (
          <button key={d} type="button" disabled={Boolean(busy)} onClick={() => move(d)} className={cn("flex min-h-16 flex-col items-center justify-center rounded-2xl border border-line bg-card p-2 text-sm transition active:scale-[0.97] disabled:opacity-50", busy === d && "ring-2 ring-primary")}>
            <span className="text-xs font-semibold uppercase text-fg-muted">{format(parseISO(d), "EEE")}</span>
            <span className="text-base font-bold">{format(parseISO(d), "MMM d")}</span>
            {d === today && <span className="text-[10px] font-semibold text-primary">Today</span>}
          </button>
        ))}
      </div>
      {conflict && (
        <div className="mt-2 rounded-2xl bg-warning/10 p-3 text-sm" role="alert">
          <p className="font-semibold text-warning">Can&apos;t move it there</p>
          <p className="mt-1 text-fg-muted">{conflict.message}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {conflict.occupied && (
              <Button size="sm" variant="secondary" onClick={() => move(conflict.date, true)} loading={busy === conflict.date}>
                Swap the two workouts
              </Button>
            )}
            {conflict.alternative && (
              <Button size="sm" onClick={() => move(conflict.alternative!)} loading={busy === conflict.alternative}>
                Use {format(parseISO(conflict.alternative), "EEE, MMM d")} instead
              </Button>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}
