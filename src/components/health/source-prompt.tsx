"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { RecordCard } from "@/components/health/activity-ui";
import { SOURCE_NAME } from "@/components/health/workout-detail";
import { Button } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { dedupeImports, type ActivitySettings, type ImportSource } from "@/lib/activity/adjust";
import { api, errorMessage } from "@/lib/client/api";
import { useRefreshNutrition, type WorkoutRow } from "@/lib/client/hooks";

const SEEN_KEY = "fuel-source-prompt-seen";

function readSeen(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]");
  } catch {
    return [];
  }
}

/** Workouts the user has already been asked about on this device, so each one asks once. */
export function useSourcePromptSeen() {
  const [seen, setSeen] = useState<string[]>(readSeen);
  const markSeen = (ids: string[]) => {
    const next = [...new Set([...seen, ...ids])].slice(-100);
    setSeen(next);
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify(next));
    } catch {
      // Private mode: it's only remembered until the page closes.
    }
  };
  return { seen: new Set(seen), markSeen };
}

/** Another app logged a workout the primary source doesn't have: offer to make that app the primary source. */
export function SourcePromptSheet({ open, missing, settings, units, onClose }: { open: boolean; missing: WorkoutRow[]; settings: ActivitySettings; units: "imperial" | "metric"; onClose: () => void }) {
  const qc = useQueryClient();
  const refresh = useRefreshNutrition();
  const [busy, setBusy] = useState(false);
  const primary = SOURCE_NAME[settings.primary_source];
  const workouts = dedupeImports(missing);
  const count = (s: ImportSource) => missing.filter((w) => w.source === s).length;
  // Whichever app has the most of the missing workouts comes first.
  const sources = [...new Set([...workouts, ...missing].map((w) => w.source as ImportSource))].sort((a, b) => count(b) - count(a));
  const names = sources.map((s) => SOURCE_NAME[s]).join(" and ");
  const what = workouts.length === 1 ? "an activity" : `${workouts.length} activities`;

  const makePrimary = async (source: ImportSource) => {
    setBusy(true);
    try {
      await api("/api/activity/settings", { method: "PUT", json: { ...settings, primary_source: source } });
      onClose();
      toast.success(`${SOURCE_NAME[source]} is now your primary source`);
      qc.invalidateQueries({ queryKey: ["me"] });
      qc.invalidateQueries({ queryKey: ["health-status"] });
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };

  return (
    <Sheet
      open={open && missing.length > 0}
      onOpenChange={(o) => !o && onClose()}
      title={`${names} logged ${what} ${primary} doesn't have`}
      description={`Only your primary source, ${primary}, adds to your calorie goal, so ${workouts.length === 1 ? "this isn't" : "these aren't"} counted.`}
    >
      <div className="space-y-3" data-testid="source-prompt">
        {workouts.map((w) => (
          <RecordCard key={w.id} w={w} label={SOURCE_NAME[w.source]} units={units} />
        ))}
        {sources.map((s, i) => (
          <Button key={s} className="w-full" variant={i === 0 ? undefined : "secondary"} onClick={() => makePrimary(s)} disabled={busy}>
            Make {SOURCE_NAME[s]} my primary source
          </Button>
        ))}
        <button className="w-full py-1 text-sm font-semibold text-primary" onClick={onClose} disabled={busy}>
          Keep {primary}
        </button>
        <p className="text-center text-xs text-fg-subtle">If you switch, {primary} activities stop adding to your goal from today on. You can change this anytime in Profile → Integrations.</p>
      </div>
    </Sheet>
  );
}
