"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Button, cn, Field, Input, Segmented, Select, Textarea } from "@/components/ui/primitives";
import { DISTANCES } from "@/lib/run/catalog";
import { distUnit, formatDuration, fromUnitDistance, parseDuration, round, toUnitDistance, type Units, formatTimeDigits } from "@/lib/run/units";

export type Priority = "A" | "B" | "C";
export type RaceEffort = "race" | "controlled" | "training";
export type Terrain = "road" | "trail" | "track" | "mixed" | "treadmill";

/** A race row as returned by /api/run/races and /api/run/races/[id]. */
export interface RaceRow {
  id: string;
  name: string;
  race_date: string;
  distance_km: number | string;
  distance_key: string | null;
  priority: Priority;
  race_effort: RaceEffort;
  target_time_s: number | string | null;
  terrain: Terrain | null;
  elevation_gain_m: number | string | null;
  location: string | null;
  notes: string | null;
  status: "upcoming" | "completed" | "dns" | "dnf" | "cancelled";
  result_time_s: number | string | null;
  feedback: { rating?: number | null; notes?: string | null } | null;
  pacing: { strategy?: string; briefing?: string } | null;
  fueling: { notes?: string | null } | null;
  plan_id?: string | null;
  label: string;
}

export interface RacePayload {
  name: string;
  race_date: string;
  distance_km?: number;
  distance_key?: string | null;
  priority: Priority;
  race_effort: RaceEffort;
  target_time_s: number | null;
  terrain: Terrain | null;
  elevation_gain_m: number | null;
  location: string | null;
  notes: string | null;
}

export const PRIORITY_INFO: Record<Priority, { label: string; text: string }> = {
  A: { label: "A · Main goal", text: "The race your plan is built around. Training peaks and tapers for this day." },
  B: { label: "B · Important tune-up", text: "A race that matters. Sessions around it are eased so you arrive fresh, without a full taper." },
  C: { label: "C · Training race", text: "Run it as part of training. Only small adjustments around it." },
};

export const EFFORT_INFO: Record<RaceEffort, { label: string; text: string }> = {
  race: { label: "All-out", text: "Race it hard. Needs the most recovery afterwards." },
  controlled: { label: "Controlled", text: "Strong but held back — a dress rehearsal rather than a max effort." },
  training: { label: "Training run", text: "Comfortable effort; treat it as a supported long or steady run." },
};

const TERRAINS: Array<{ value: Terrain; label: string }> = [
  { value: "road", label: "Road" },
  { value: "trail", label: "Trail" },
  { value: "track", label: "Track" },
  { value: "mixed", label: "Mixed" },
  { value: "treadmill", label: "Treadmill" },
];

export function PriorityBadge({ p, className }: { p: string; className?: string }) {
  return <span className={cn("inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-bold", p === "A" ? "bg-primary text-on-primary" : p === "B" ? "bg-primary-soft text-primary dark:text-primary-bright" : "bg-muted text-fg-muted", className)}>{p}</span>;
}

const FT_PER_M = 3.28084;
const num = (v: number | string | null | undefined) => (v === null || v === undefined || v === "" ? null : Number(v));

/**
 * Shared add/edit race form. In edit mode the distance is shown read-only
 * (the race API doesn't allow changing a race's distance after creation).
 */
export function RaceForm({ units, initial, submitLabel, onSubmit, busy }: { units: Units; initial?: RaceRow | null; submitLabel: string; onSubmit: (payload: RacePayload) => void | Promise<void>; busy?: boolean }) {
  const editing = Boolean(initial);
  const initKm = num(initial?.distance_km);
  const initKey = initial ? (initial.distance_key && DISTANCES.some((d) => d.key === initial.distance_key) ? initial.distance_key : (DISTANCES.find((d) => initKm !== null && Math.abs(d.km - initKm) < 0.05)?.key ?? "custom")) : "half";
  const [name, setName] = useState(initial?.name ?? "");
  const [date, setDate] = useState(initial?.race_date ?? "");
  const [distKey, setDistKey] = useState<string>(initKey);
  const [custom, setCustom] = useState(initKm !== null && initKey === "custom" ? String(round(toUnitDistance(initKm, units), 2)) : "");
  const [priority, setPriority] = useState<Priority>(initial?.priority ?? "A");
  const [effort, setEffort] = useState<RaceEffort>(initial?.race_effort ?? "race");
  const [target, setTarget] = useState(num(initial?.target_time_s) ? formatDuration(num(initial?.target_time_s), { forceHours: true }) : "");
  const [terrain, setTerrain] = useState<Terrain | "">(initial?.terrain ?? "");
  const initElev = num(initial?.elevation_gain_m);
  const [elev, setElev] = useState(initElev !== null ? String(Math.round(units === "imperial" ? initElev * FT_PER_M : initElev)) : "");
  const [location, setLocation] = useState(initial?.location ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return toast.error("Give the race a name.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return toast.error("Pick the race date.");
    let distance_km: number | undefined;
    let distance_key: string | null | undefined;
    if (!editing) {
      if (distKey === "custom") {
        const v = Number(custom);
        if (!Number.isFinite(v) || v <= 0) return toast.error(`Enter the race distance in ${distUnit(units)}.`);
        distance_km = round(fromUnitDistance(v, units), 3);
        if (distance_km > 400) return toast.error("That distance is longer than Fuel Run supports.");
        distance_key = null;
      } else {
        const d = DISTANCES.find((x) => x.key === distKey);
        if (!d) return toast.error("Pick a distance.");
        distance_km = d.km;
        distance_key = d.key;
      }
    }
    let target_time_s: number | null = null;
    if (target.trim()) {
      target_time_s = parseDuration(target);
      if (!target_time_s) return toast.error("Target time should look like 1:45:00 or 25:30.");
    }
    let elevation_gain_m: number | null = null;
    if (elev.trim()) {
      const v = Number(elev);
      if (!Number.isFinite(v) || v < 0) return toast.error("Elevation gain should be a positive number.");
      elevation_gain_m = round(units === "imperial" ? v / FT_PER_M : v, 1);
      if (elevation_gain_m > 20000) return toast.error("That elevation gain looks too high.");
    }
    await onSubmit({
      name: name.trim(),
      race_date: date,
      ...(editing ? {} : { distance_km, distance_key }),
      priority,
      race_effort: priority === "A" ? "race" : effort,
      target_time_s,
      terrain: terrain || null,
      elevation_gain_m,
      location: location.trim() || null,
      notes: notes.trim() || null,
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Race name" htmlFor="race-name">
        <Input id="race-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="e.g. City Half Marathon" autoComplete="off" />
      </Field>
      <Field label="Date" htmlFor="race-date">
        <Input id="race-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      {editing ? (
        <Field label="Distance" hint="To race a different distance, add a new race.">
          <div className="flex h-12 items-center rounded-2xl border border-line bg-muted px-4 text-base text-fg-muted">{initial?.label}</div>
        </Field>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          <Field label="Distance" htmlFor="race-distance">
            <Select id="race-distance" value={distKey} onChange={(e) => setDistKey(e.target.value)}>
              {DISTANCES.map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
              <option value="custom">Custom distance</option>
            </Select>
          </Field>
          {distKey === "custom" && (
            <Field label={`Custom distance (${distUnit(units)})`} htmlFor="race-custom">
              <Input id="race-custom" inputMode="decimal" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={units === "imperial" ? "e.g. 8" : "e.g. 12"} />
            </Field>
          )}
        </div>
      )}

      <div>
        <p className="mb-1.5 text-[13px] font-medium text-fg-muted">Priority</p>
        <div className="space-y-2" role="radiogroup" aria-label="Priority">
          {(Object.keys(PRIORITY_INFO) as Priority[]).map((p) => (
            <button key={p} type="button" role="radio" aria-checked={priority === p} onClick={() => setPriority(p)} className={cn("w-full rounded-2xl border px-4 py-3 text-left transition", priority === p ? "border-primary bg-primary-soft" : "border-line bg-elevated")}>
              <span className={cn("block text-sm font-semibold", priority === p && "text-primary dark:text-primary-bright")}>{PRIORITY_INFO[p].label}</span>
              <span className="block text-xs text-fg-muted">{PRIORITY_INFO[p].text}</span>
            </button>
          ))}
        </div>
        {priority === "A" && !editing && <p className="mt-1.5 text-xs text-fg-subtle">If you already have a plan built around another race, this one is added as a B race.</p>}
      </div>

      {priority !== "A" && (
        <Field label="How will you run it?" hint={EFFORT_INFO[effort].text}>
          <Segmented<RaceEffort> value={effort} onChange={setEffort} size="sm" options={(Object.keys(EFFORT_INFO) as RaceEffort[]).map((k) => ({ value: k, label: EFFORT_INFO[k].label }))} />
        </Field>
      )}

      <Field label="Target time (optional)" htmlFor="race-target" hint="h:mm:ss, e.g. 1:59:00. Leave empty to use Fuel Run's estimate.">
        <Input id="race-target" value={target} onChange={(e) => setTarget(formatTimeDigits(e.target.value))} placeholder="h:mm:ss" inputMode="numeric" autoComplete="off" />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Terrain" htmlFor="race-terrain">
          <Select id="race-terrain" value={terrain} onChange={(e) => setTerrain(e.target.value as Terrain | "")}>
            <option value="">Not set</option>
            {TERRAINS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={`Elevation gain (${units === "imperial" ? "ft" : "m"})`} htmlFor="race-elev">
          <Input id="race-elev" inputMode="numeric" value={elev} onChange={(e) => setElev(e.target.value)} placeholder="Optional" />
        </Field>
      </div>

      <Field label="Location (optional)" htmlFor="race-location">
        <Input id="race-location" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={120} placeholder="City or venue" />
      </Field>
      <Field label="Notes (optional)" htmlFor="race-notes">
        <Textarea id="race-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} placeholder="Course details, start wave, travel…" />
      </Field>

      <Button type="submit" className="w-full" loading={busy}>
        {submitLabel}
      </Button>
    </form>
  );
}
