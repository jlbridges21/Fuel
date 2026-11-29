/**
 * Fuel Run unit helpers (deterministic, no AI). Internally everything is
 * kilometres, seconds and seconds-per-kilometre; conversion happens at display.
 */
export type Units = "imperial" | "metric";

export const KM_PER_MI = 1.609344;

export const round = (v: number, d = 0) => {
  const f = 10 ** d;
  return Math.round(v * f) / f;
};

export const kmToMi = (km: number) => km / KM_PER_MI;
export const miToKm = (mi: number) => mi * KM_PER_MI;

/** Distance in the user's unit. */
export function toUnitDistance(km: number, units: Units): number {
  return units === "imperial" ? kmToMi(km) : km;
}
export function fromUnitDistance(v: number, units: Units): number {
  return units === "imperial" ? miToKm(v) : v;
}
export const distUnit = (units: Units) => (units === "imperial" ? "mi" : "km");

export function formatDistance(km: number | null | undefined, units: Units, digits?: number): string {
  if (km === null || km === undefined || !Number.isFinite(km)) return "—";
  const v = toUnitDistance(km, units);
  const d = digits ?? (v < 10 ? 1 : v < 100 ? 1 : 0);
  return `${round(v, d).toFixed(d).replace(/\.0$/, "")} ${distUnit(units)}`;
}

/** Short metres/yards display for interval reps (400 m, 800 m, 1 mi…). */
export function formatRepDistance(m: number, units: Units): string {
  if (units === "imperial" && Math.abs(m - 1609.344) < 5) return "1 mi";
  if (units === "imperial" && Math.abs(m - 3218.688) < 5) return "2 mi";
  if (m >= 1000 && m % 1000 === 0 && units === "metric") return `${m / 1000} km`;
  if (m >= 2000 && units === "imperial") return `${round(kmToMi(m / 1000), 1)} mi`;
  if (m >= 1000 && units === "metric") return `${round(m / 1000, 1)} km`;
  return `${Math.round(m)} m`;
}

/** "1:23:45", "45:07" or "0:42". */
export function formatDuration(totalSeconds: number | null | undefined, opts: { forceHours?: boolean } = {}): string {
  if (totalSeconds === null || totalSeconds === undefined || !Number.isFinite(totalSeconds)) return "—";
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0 || opts.forceHours) return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

/** Friendly minutes: "45 min", "1 h 20 min". */
export function formatMinutes(min: number | null | undefined): string {
  if (min === null || min === undefined || !Number.isFinite(min)) return "—";
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

/**
 * Parse "1:23:45", "23:45", "45" (minutes) or "1h 20m" into seconds.
 * Returns null for anything unparseable or non-positive.
 */
export function parseDuration(input: string | null | undefined): number | null {
  if (!input) return null;
  const s = input.trim().toLowerCase();
  if (!s) return null;
  const hm = s.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+(?:\.\d+)?)\s*m(?:in(?:utes?)?)?)?\s*(?:(\d+(?:\.\d+)?)\s*s(?:ec(?:onds?)?)?)?$/);
  if (hm && (hm[1] || hm[2] || hm[3])) {
    const v = Number(hm[1] ?? 0) * 3600 + Number(hm[2] ?? 0) * 60 + Number(hm[3] ?? 0);
    return v > 0 ? v : null;
  }
  const parts = s.split(":");
  if (parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  const nums = parts.map(Number);
  let v: number;
  if (nums.length === 1) v = nums[0] * 60;
  else if (nums.length === 2) {
    if (nums[1] >= 60) return null;
    v = nums[0] * 60 + nums[1];
  } else {
    if (nums[1] >= 60 || nums[2] >= 60) return null;
    v = nums[0] * 3600 + nums[1] * 60 + nums[2];
  }
  return v > 0 ? v : null;
}

/**
 * Live-format a time field as the user types digits, filling from the right:
 * "2" → "2", "250" → "2:50", "2501" → "25:01", "25015" → "2:50:15".
 * Phone number pads have no ":" key, so the colons are inserted for them.
 * Any non-digits (including pasted colons) are dropped and re-placed.
 */
export function formatTimeDigits(input: string): string {
  const d = input.replace(/\D/g, "").replace(/^0+/, "").slice(0, 6);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, -2)}:${d.slice(-2)}`;
  return `${d.slice(0, -4)}:${d.slice(-4, -2)}:${d.slice(-2)}`;
}

/** Pace s/km → "9:30" in the user's unit (no suffix). */
export function paceValue(sPerKm: number, units: Units): string {
  const s = units === "imperial" ? sPerKm * KM_PER_MI : sPerKm;
  return formatDuration(s);
}
export const paceUnit = (units: Units) => (units === "imperial" ? "/mi" : "/km");

export function formatPace(sPerKm: number | null | undefined, units: Units): string {
  if (!sPerKm || !Number.isFinite(sPerKm)) return "—";
  return `${paceValue(sPerKm, units)}${paceUnit(units)}`;
}

/** Range is [faster, slower] in s/km; displayed "10:45–11:30/mi". */
export function formatPaceRange(r: { min: number; max: number } | null | undefined, units: Units): string {
  if (!r) return "—";
  return `${paceValue(r.min, units)}–${paceValue(r.max, units)}${paceUnit(units)}`;
}

/** Parse a pace typed in the user's unit ("9:30") into s/km. */
export function parsePace(input: string, units: Units): number | null {
  const s = parseDuration(input.includes(":") ? input : `${input}:00`);
  if (!s) return null;
  const perKm = units === "imperial" ? s / KM_PER_MI : s;
  return perKm > 120 && perKm < 2400 ? perKm : null;
}

/** Average pace from distance and duration (null if either is missing). */
export function paceFrom(distanceKm: number | null | undefined, durationS: number | null | undefined): number | null {
  if (!distanceKm || !durationS || distanceKm <= 0 || durationS <= 0) return null;
  return durationS / distanceKm;
}

/** Treadmill speed for a pace. mph = 60 ÷ (min per mile); km/h = 60 ÷ (min per km). */
export function treadmillSpeed(sPerKm: number): { kmh: number; mph: number } {
  const kmh = 3600 / sPerKm;
  return { kmh: round(kmh, 1), mph: round(kmh / KM_PER_MI, 1) };
}

export function formatSpeedRange(r: { min: number; max: number }, units: Units): string {
  const fast = treadmillSpeed(r.min);
  const slow = treadmillSpeed(r.max);
  return units === "imperial" ? `${slow.mph.toFixed(1)}–${fast.mph.toFixed(1)} mph` : `${slow.kmh.toFixed(1)}–${fast.kmh.toFixed(1)} km/h`;
}
