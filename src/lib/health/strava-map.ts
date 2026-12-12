/**
 * Pure Strava → Point & Eat mapping (no I/O, safe on client and server, unit tested).
 * Reference: developers.strava.com/docs/reference (SummaryActivity / DetailedActivity, SportType).
 */
import type { Activity } from "../activity/exercise";

/** Every Strava SportType (2026). Unknown future types still import, as "other". */
const SPORT_MAP: Record<string, Activity> = {
  Run: "running",
  TrailRun: "running",
  VirtualRun: "running",
  Walk: "walking",
  Wheelchair: "other",
  Hike: "hiking",
  Snowshoe: "hiking",
  Ride: "cycling",
  VirtualRide: "cycling",
  EBikeRide: "cycling",
  MountainBikeRide: "cycling",
  EMountainBikeRide: "cycling",
  GravelRide: "cycling",
  Handcycle: "cycling",
  Velomobile: "cycling",
  Swim: "swimming",
  WeightTraining: "strength",
  Crossfit: "hiit",
  HighIntensityIntervalTraining: "hiit",
  Elliptical: "elliptical",
  StairStepper: "elliptical",
  Rowing: "rowing",
  VirtualRow: "rowing",
  Canoeing: "rowing",
  Kayaking: "rowing",
  StandUpPaddling: "rowing",
  Badminton: "sports",
  Basketball: "sports",
  Cricket: "sports",
  Golf: "sports",
  Padel: "sports",
  Pickleball: "sports",
  Racquetball: "sports",
  Soccer: "sports",
  Squash: "sports",
  TableTennis: "sports",
  Tennis: "sports",
  Volleyball: "sports",
};

const SPORT_LABEL: Record<string, string> = {
  HighIntensityIntervalTraining: "HIIT",
  EBikeRide: "E-Bike Ride",
  EMountainBikeRide: "E-Mountain Bike Ride",
  StandUpPaddling: "Stand-Up Paddling",
  Crossfit: "CrossFit",
};

export function stravaActivity(sportType: string | null | undefined, legacyType?: string | null): Activity {
  return SPORT_MAP[sportType ?? ""] ?? SPORT_MAP[legacyType ?? ""] ?? "other";
}

/** "MountainBikeRide" → "Mountain Bike Ride". */
export function stravaSportLabel(sportType: string | null | undefined): string | null {
  if (!sportType) return null;
  return SPORT_LABEL[sportType] ?? sportType.replace(/([a-z])([A-Z])/g, "$1 $2");
}

/** Garmin activity id when the Strava activity was uploaded by Garmin Connect (upload external_id "garmin_push_123…"). */
export function garminIdFromUpload(externalId: unknown): string | null {
  if (typeof externalId !== "string") return null;
  const m = externalId.match(/^garmin_[a-z_]*?(\d{6,})/i);
  return m ? m[1] : null;
}

type Obj = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export interface StravaWorkout {
  external_id: string;
  local_date: string | undefined;
  activity: Activity;
  started_at: string;
  duration_min: number | null;
  distance_km: number | null;
  /** Energy reported by Strava (detailed `calories`, else ride `kilojoules` ≈ kcal), or null. */
  calories: number | null;
  meta: StravaMeta;
}

export interface StravaMeta {
  provider: "strava";
  sportType: string | null;
  sportLabel: string | null;
  device: string | null;
  /** Garmin activity id when the Strava copy came from Garmin Connect. */
  garminActivityId: string | null;
  private: boolean;
  calorieOrigin: "calories" | "kilojoules" | null;
  /** Whether the detailed representation (with calories/device) was read. */
  detailed: boolean;
}

/**
 * Normalize a Strava SummaryActivity or DetailedActivity. Returns null for
 * anything without an id or a valid start. Activity titles, descriptions,
 * maps/routes, photos and other athletes' data are never kept.
 */
export function parseStravaActivity(a: unknown): StravaWorkout | null {
  if (!a || typeof a !== "object") return null;
  const o = a as Obj;
  const id = o.id;
  if (typeof id !== "number" && typeof id !== "string") return null;
  const startIso = str(o.start_date);
  const start = startIso ? new Date(startIso) : null;
  if (!start || Number.isNaN(start.getTime())) return null;
  // start_date_local is the athlete's wall-clock time written with a "Z" — its date part is the local day.
  const local = str(o.start_date_local);
  const sport = str(o.sport_type) ?? str(o.type);
  const moving = num(o.moving_time);
  const elapsed = num(o.elapsed_time);
  const seconds = moving && moving > 0 ? moving : elapsed;
  const meters = num(o.distance);
  const kcal = num(o.calories);
  const kj = num(o.kilojoules);
  const calories = kcal !== null && kcal > 0 ? kcal : kj !== null && kj > 0 ? kj : null;
  return {
    external_id: String(id),
    local_date: local && /^\d{4}-\d{2}-\d{2}/.test(local) ? local.slice(0, 10) : undefined,
    activity: stravaActivity(sport, str(o.type)),
    started_at: start.toISOString(),
    duration_min: seconds !== null && seconds > 0 ? Math.round((seconds / 60) * 10) / 10 : null,
    distance_km: meters !== null && meters > 0 ? Math.round(meters) / 1000 : null,
    calories,
    meta: {
      provider: "strava",
      sportType: sport,
      sportLabel: stravaSportLabel(sport),
      device: str(o.device_name),
      garminActivityId: garminIdFromUpload(o.external_id),
      private: o.private === true || o.visibility === "only_me",
      calorieOrigin: kcal !== null && kcal > 0 ? "calories" : calories !== null ? "kilojoules" : null,
      detailed: "calories" in o || "device_name" in o,
    },
  };
}

/** Strava activity page (required "View on Strava" link target). */
export const stravaActivityUrl = (id: string) => `https://www.strava.com/activities/${encodeURIComponent(id)}`;

/** Scopes Point & Eat asks for. Private activities only when the athlete opts in. */
export function stravaScopes(includePrivate: boolean): string {
  return includePrivate ? "read,activity:read_all" : "read,activity:read";
}

export function grantedActivityScope(scope: string | null | undefined): "all" | "public" | null {
  const s = (scope ?? "").split(/[,\s]+/);
  if (s.includes("activity:read_all")) return "all";
  if (s.includes("activity:read")) return "public";
  return null;
}
