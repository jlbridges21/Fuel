"use client";
import { format, parseISO } from "date-fns";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { ACTIVITY_EMOJI } from "@/components/health/global-sheets";
import { PoweredByStrava, ViewOnStrava } from "@/components/health/strava-brand";
import { Button, cn, Input, Tag } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { CALORIE_BASIS_LABEL, workoutNetKcal, type CalorieBasis } from "@/lib/activity/adjust";
import { ACTIVITY_LABEL, type Activity } from "@/lib/activity/exercise";
import { api, errorMessage } from "@/lib/client/api";
import { useRefreshNutrition } from "@/lib/client/hooks";
import { stravaActivityUrl } from "@/lib/health/strava-map";

export const SOURCE_NAME = { apple_health: "Apple Health", garmin: "Garmin", strava: "Strava", manual: "Manual" } as const;

export interface WorkoutDetailData {
  id: string;
  activity: string;
  status: "planned" | "completed" | "cancelled";
  source: "manual" | "apple_health" | "garmin" | "strava";
  external_id?: string | null;
  source_meta?: { sportLabel?: string | null; device?: string | null; garminActivityId?: string | null; private?: boolean } | null;
  logged_at: string;
  local_date: string;
  duration_min: number | null;
  distance_km: number | null;
  calories: number | null;
  calories_source: "manual" | "estimate" | "imported" | null;
  override_kcal: number | null;
  excluded: boolean;
  matched_entry_id?: string | null;
  /** False when another source's copy of the same session is the one counted. */
  counted?: boolean;
}

export const activityLabel = (a: string) => ACTIVITY_LABEL[a as Activity] ?? a;
export const activityEmoji = (a: string) => ACTIVITY_EMOJI[a as Activity] ?? "✨";

export function fmtDistance(km: number | null, units: "imperial" | "metric") {
  if (km === null || km <= 0) return null;
  return units === "imperial" ? `${(km / 1.609344).toFixed(1)} mi` : `${km.toFixed(1)} km`;
}

export function fmtDuration(min: number | null) {
  if (min === null || min <= 0) return null;
  const m = Math.round(min);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

/** Short label for where a workout's calories came from. */
export function calorieSourceLabel(w: Pick<WorkoutDetailData, "source" | "calories_source" | "override_kcal" | "calories">): string {
  if (w.override_kcal !== null) return "your override";
  if (w.calories === null) return "calories unknown";
  if (w.calories_source === "estimate") return "Point & Eat estimate";
  if (w.calories_source === "manual") return "entered by you";
  return `${SOURCE_NAME[w.source]}-reported`;
}

/** One workout row: everything visible without truncating the important parts. */
export function WorkoutLine({ w, units, bodyKg, onClick, right }: { w: WorkoutDetailData; units: "imperial" | "metric"; bodyKg: number | null; onClick?: () => void; right?: React.ReactNode }) {
  const net = workoutNetKcal({ ...w, calories_source: w.calories_source ?? undefined }, bodyKg);
  const bits = [fmtDistance(w.distance_km, units), fmtDuration(w.duration_min)].filter(Boolean);
  const kcal = w.override_kcal ?? w.calories;
  return (
    <div className={cn("flex items-center gap-2.5 rounded-xl bg-muted px-3 py-2.5 text-sm", w.excluded && "opacity-60")}>
      <button onClick={onClick} className="flex min-w-0 flex-1 items-center gap-2.5 text-left" disabled={!onClick}>
        <span className="text-lg" aria-hidden>
          {activityEmoji(w.activity)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-1.5 font-semibold">
            {activityLabel(w.activity)}
            {w.status === "planned" && <span className="text-xs font-medium text-primary dark:text-primary-bright">planned</span>}
            {w.excluded && <span className="text-xs font-medium text-fg-muted">excluded</span>}
          </span>
          <span className="block text-xs text-fg-muted tabular">
            {bits.join(" · ")}
            {bits.length && kcal !== null ? " · " : ""}
            {kcal !== null ? `${Math.round(kcal).toLocaleString()} kcal ${calorieSourceLabel(w)}` : bits.length ? " · calories unknown" : "calories unknown"}
            {!w.excluded && net.basis === "wearable_gross" && net.kcal !== null ? ` · ${net.kcal.toLocaleString()} counted` : ""}
          </span>
        </span>
      </button>
      {right ?? <Tag tone={w.source === "manual" ? "success" : "primary"}>{SOURCE_NAME[w.source]}</Tag>}
    </div>
  );
}

export function WorkoutDetailSheet({ w, units, bodyKg, onClose }: { w: WorkoutDetailData | null; units: "imperial" | "metric"; bodyKg: number | null; onClose: () => void }) {
  return (
    <Sheet open={Boolean(w)} onOpenChange={(o) => !o && onClose()} title={w ? activityLabel(w.activity) : ""}>
      {w && <WorkoutDetail key={w.id} w={w} units={units} bodyKg={bodyKg} onClose={onClose} />}
    </Sheet>
  );
}

function WorkoutDetail({ w, units, bodyKg, onClose }: { w: WorkoutDetailData; units: "imperial" | "metric"; bodyKg: number | null; onClose: () => void }) {
  const refresh = useRefreshNutrition();
  const [override, setOverride] = useState(w.override_kcal !== null ? String(Math.round(w.override_kcal)) : "");
  const [busy, setBusy] = useState(false);
  const toUnit = (km: number | null) => (km === null ? "" : String(Math.round((units === "imperial" ? km / 1.609344 : km) * 100) / 100));
  const [dur, setDur] = useState(w.duration_min !== null ? String(Math.round(w.duration_min)) : "");
  const [dist, setDist] = useState(toUnit(w.distance_km));
  const net = workoutNetKcal({ ...w, calories_source: w.calories_source ?? undefined }, bodyKg);
  const pace = w.distance_km && w.duration_min && (w.activity === "running" || w.activity === "walking" || w.activity === "hiking") ? w.duration_min / (units === "imperial" ? w.distance_km / 1.609344 : w.distance_km) : null;

  const patch = async (body: Record<string, unknown>, msg: string) => {
    setBusy(true);
    try {
      await api(`/api/exercise/${w.id}`, { method: "PATCH", json: body });
      refresh();
      toast.success(msg);
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };
  const remove = async () => {
    setBusy(true);
    try {
      await api(`/api/exercise/${w.id}`, { method: "DELETE" });
      refresh();
      toast.success(w.source === "manual" ? "Workout deleted" : "Workout excluded");
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };

  const row = (l: string, v: React.ReactNode) => (
    <div className="flex justify-between gap-3 py-2 text-sm">
      <span className="text-fg-muted">{l}</span>
      <span className="text-right tabular">{v}</span>
    </div>
  );
  const basisText: Record<CalorieBasis, string> = {
    ...CALORIE_BASIS_LABEL,
    wearable_gross: `Garmin's ${w.calories ? Math.round(w.calories).toLocaleString() : "—"} kcal includes resting energy you'd burn anyway; Point & Eat subtracts about ${w.calories && net.kcal !== null ? Math.round(w.calories - net.kcal) : "—"} kcal for the ${fmtDuration(w.duration_min) ?? "workout"}.`,
  };

  return (
    <div className="space-y-4">
      <div className="divide-y divide-line rounded-2xl border border-line px-4">
        {row("When", format(parseISO(w.logged_at), "EEE, MMM d · h:mm a"))}
        {row("Status", w.status === "planned" ? "Planned" : "Completed")}
        {row("Source", SOURCE_NAME[w.source])}
        {w.source === "strava" && w.source_meta?.sportLabel && row("Strava activity type", w.source_meta.sportLabel)}
        {/* Strava API Agreement §4.4: data recorded on a Garmin device is attributed to Garmin. */}
        {w.source === "strava" && w.source_meta?.device && row("Recorded with", /garmin/i.test(w.source_meta.device) ? `${w.source_meta.device} (Garmin)` : w.source_meta.device)}
        {fmtDistance(w.distance_km, units) && row("Distance", fmtDistance(w.distance_km, units))}
        {fmtDuration(w.duration_min) && row("Duration", fmtDuration(w.duration_min))}
        {pace && row("Pace", `${Math.floor(pace)}:${String(Math.round((pace % 1) * 60)).padStart(2, "0")} /${units === "imperial" ? "mi" : "km"}`)}
        {row("Calories", w.calories !== null ? `${Math.round(w.calories).toLocaleString()} kcal (${calorieSourceLabel({ ...w, override_kcal: null })})` : "Not provided")}
        {row("Counts toward goal", w.excluded ? "Excluded" : w.counted === false && w.status === "completed" ? "No — counted once from your activity source" : net.kcal !== null ? `${Math.round(net.kcal).toLocaleString()} kcal` : "—")}
      </div>
      {!w.excluded && net.basis !== "unknown" && <p className="text-xs text-fg-subtle">{basisText[net.basis]}</p>}
      {w.source === "strava" && w.external_id && (
        <div className="flex items-center justify-between rounded-2xl bg-muted px-4 py-3">
          <ViewOnStrava href={stravaActivityUrl(w.external_id)} />
          <PoweredByStrava />
        </div>
      )}

      {w.source === "manual" && (
        <div className="space-y-2">
          <div className="text-sm font-semibold">Edit workout</div>
          <div className="grid grid-cols-2 gap-2">
            <Input inputMode="numeric" placeholder="Minutes" value={dur} onChange={(e) => setDur(e.target.value.replace(/[^\d]/g, ""))} aria-label="Duration in minutes" />
            <Input inputMode="decimal" placeholder={units === "imperial" ? "Miles" : "Kilometers"} value={dist} onChange={(e) => setDist(e.target.value.replace(/[^\d.]/g, ""))} aria-label={units === "imperial" ? "Distance in miles" : "Distance in kilometers"} />
          </div>
          <Button
            variant="secondary"
            className="w-full"
            disabled={busy || (dur === (w.duration_min !== null ? String(Math.round(w.duration_min)) : "") && dist === toUnit(w.distance_km))}
            onClick={() => patch({ duration_min: dur ? Number(dur) : null, distance_km: dist ? Number(dist) * (units === "imperial" ? 1.609344 : 1) : null }, "Workout updated")}
          >
            Save changes
          </Button>
        </div>
      )}

      <div className="space-y-2">
        <div className="text-sm font-semibold">Override calories</div>
        <div className="flex gap-2">
          <Input inputMode="numeric" placeholder={net.kcal !== null ? String(Math.round(net.kcal)) : "kcal"} value={override} onChange={(e) => setOverride(e.target.value.replace(/[^\d]/g, ""))} aria-label="Override calories" />
          <Button disabled={busy || override === ""} onClick={() => patch({ override_kcal: Number(override) }, "Calories updated")}>
            Save
          </Button>
        </div>
        {w.override_kcal !== null && (
          <button className="text-sm font-semibold text-primary" onClick={() => patch({ override_kcal: null }, "Override removed")} disabled={busy}>
            Use {w.source === "manual" ? "the estimate" : `${SOURCE_NAME[w.source]}'s number`} again
          </button>
        )}
        <p className="text-xs text-fg-subtle">Exercise calories above resting. Syncs never overwrite your override.</p>
      </div>

      <div className="flex gap-2">
        {w.excluded ? (
          <Button variant="secondary" className="flex-1" onClick={() => patch({ excluded: false }, "Workout included")} disabled={busy}>
            Include again
          </Button>
        ) : w.source === "manual" ? (
          <Button variant="secondary" className="flex-1 text-danger" onClick={remove} disabled={busy}>
            Delete workout
          </Button>
        ) : (
          <Button variant="secondary" className="flex-1" onClick={remove} disabled={busy}>
            Exclude from goals
          </Button>
        )}
      </div>
      {w.source !== "manual" && !w.excluded && <p className="text-xs text-fg-subtle">Excluding keeps it out of your goals and charts, and future syncs won&apos;t bring it back.</p>}
      <Link href="/progress?tab=activity" onClick={onClose} className="block text-center text-sm font-semibold text-primary">
        View activity history
      </Link>
    </div>
  );
}
