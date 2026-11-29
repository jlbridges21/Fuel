/** Training plan exports: CSV (formula-injection safe) and ICS (all-day events, time-zone independent). */
import { toCsv } from "../csv";
import { mainZone, typeLabel, type Segment, type Targets } from "./workout-model";
import { formatDistance, formatMinutes, formatPaceRange, type Units } from "./units";
import { ZONE_LABEL } from "./performance";

export interface ExportWorkout {
  id: string;
  scheduled_date: string;
  kind: string;
  type: string;
  title: string;
  phase: string | null;
  status: string;
  planned_distance_km: number | null;
  planned_duration_min: number | null;
  purpose: string | null;
  structure: Segment[];
  targets: Targets | Record<string, never>;
  plan_version: number;
}
export interface ExportResult {
  workout_id: string | null;
  local_date: string;
  activity_type: string;
  completion: string;
  distance_km: number | null;
  moving_s: number | null;
  avg_pace_s_per_km: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  source: string;
  rpe: number | null;
  difficulty: number | null;
  fatigue: string | null;
  pain: string | null;
}

const dist = (km: number | null, units: Units) => (km === null ? null : Math.round((units === "imperial" ? km / 1.609344 : km) * 100) / 100);
const pace = (s: number | null, units: Units) => (s ? Math.round((units === "imperial" ? s * 1.609344 : s) / 6) / 10 : null);

export function workoutsCsv(workouts: ExportWorkout[], results: ExportResult[], units: Units): string {
  const u = units === "imperial" ? "mi" : "km";
  const byW = new Map(results.filter((r) => r.workout_id).map((r) => [r.workout_id!, r]));
  const headers = ["Date", "Type", "Title", "Phase", "Status", `Planned distance (${u})`, "Planned duration (min)", "Target", `Actual distance (${u})`, "Actual moving time (min)", `Actual pace (min/${u})`, "Avg HR", "Max HR", "Effort (RPE)", "Difficulty vs expected", "Fatigue", "Pain", "Data source", "Plan version"];
  const rows = workouts.map((w) => {
    const r = byW.get(w.id);
    const zones = "zones" in w.targets ? w.targets.zones : {};
    const z = w.kind === "run" ? mainZone(w.structure, w.type) : null;
    return [
      w.scheduled_date, typeLabel(w.type), w.title, w.phase, w.status, dist(w.planned_distance_km, units), w.planned_duration_min, z ? `${ZONE_LABEL[z]} ${formatPaceRange(zones[z], units)}` : "",
      dist(r?.distance_km ?? null, units), r?.moving_s ? Math.round(r.moving_s / 6) / 10 : null, pace(r?.avg_pace_s_per_km ?? null, units), r?.avg_hr ?? null, r?.max_hr ?? null, r?.rpe ?? null, r?.difficulty ?? null, r?.fatigue ?? null, r?.pain ?? null, r?.source ?? null, w.plan_version,
    ];
  });
  // Unplanned activity too
  for (const r of results.filter((x) => !x.workout_id)) rows.push([r.local_date, r.activity_type, "Unplanned", null, "completed", null, null, "", dist(r.distance_km, units), r.moving_s ? Math.round(r.moving_s / 6) / 10 : null, pace(r.avg_pace_s_per_km, units), r.avg_hr, r.max_hr, r.rpe, r.difficulty, r.fatigue, r.pain, r.source, null]);
  rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return toCsv(headers, rows);
}

const icsEscape = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const fold = (line: string) => {
  const out: string[] = [];
  let l = line;
  while (l.length > 74) {
    out.push(l.slice(0, 74));
    l = " " + l.slice(74);
  }
  out.push(l);
  return out.join("\r\n");
};

/** All-day events (no time-zone drift). Static exports don't update when the plan changes; the subscription feed does. */
export function plansIcs(workouts: ExportWorkout[], units: Units, opts: { calName: string; appUrl: string; stamp?: Date }): string {
  const stamp = (opts.stamp ?? new Date()).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Fuel Run//Training Plan//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${icsEscape(opts.calName)}`];
  for (const w of workouts.filter((x) => x.status !== "cancelled")) {
    const d = w.scheduled_date.replace(/-/g, "");
    const next = new Date(Date.parse(w.scheduled_date) + 86_400_000).toISOString().slice(0, 10).replace(/-/g, "");
    const zones = "zones" in w.targets ? w.targets.zones : {};
    const z = w.kind === "run" ? mainZone(w.structure, w.type) : null;
    const desc = [
      w.planned_distance_km ? `Distance: ${formatDistance(w.planned_distance_km, units)}` : null,
      w.planned_duration_min ? `About ${formatMinutes(w.planned_duration_min)}` : null,
      z && zones[z] ? `Target: ${formatPaceRange(zones[z], units)} (${ZONE_LABEL[z]})` : null,
      w.purpose,
      "Future workouts may change as Fuel Run adapts your plan.",
      `${opts.appUrl}/run/workout/${w.id}`,
    ].filter(Boolean).join("\n");
    lines.push("BEGIN:VEVENT", `UID:${w.id}@fuelrun`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${next}`, `SUMMARY:${icsEscape(`${w.title}${w.planned_distance_km ? ` · ${formatDistance(w.planned_distance_km, units)}` : ""}`)}`, `DESCRIPTION:${icsEscape(desc)}`, `URL:${opts.appUrl}/run/workout/${w.id}`, "TRANSP:TRANSPARENT", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
