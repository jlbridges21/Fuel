import "server-only";
import { addDaysIso, todayIn } from "../dates";
import { createAdminClient } from "../supabase/server";
import { decrypt } from "./crypto";
import { ingest, logSyncError, type DayRow, type WeightRow, type WorkoutRow } from "./ingest";

/**
 * Garmin Connect Personal API (official, free, self-serve per-user key).
 *   Key:   connect.garmin.com/app/settings/personalApiToken (30d–1y expiry)
 *   Token: POST {BASE}/personalapitoken-service/personal-api/personal-api-key/token
 *          Authorization: ApiKey <key>  → plain-text JWT, valid ≤24 h
 *   Data:  Authorization: Bearer <token>
 *     GET /usersummary-service/v2/dailysummaries?startDate&endDate   → { data: [...] }
 *     GET /weight-service/weight/range/{start}/{end}?includeAll=true
 *     GET /activitylist-service/activities/search/activities?start=0&limit=20&startDate&endDate
 * Response field names aren't published in readable form, so parsing is
 * tolerant of several likely names and unknown values stay null.
 */
export const GARMIN_BASE = process.env.GARMIN_PERSONAL_API_BASE_URL || "https://personal.connectapi.garmin.com";
const TIMEOUT = 15_000;

export class GarminError extends Error {
  constructor(
    public kind: "invalid_key" | "expired" | "rate_limited" | "unavailable" | "unexpected",
    message: string,
  ) {
    super(message);
  }
}

const tokenCache = new Map<string, { token: string; exp: number }>();

async function http(url: string, init: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, cache: "no-store" });
  } catch {
    throw new GarminError("unavailable", "Couldn't reach Garmin. Try again shortly.");
  } finally {
    clearTimeout(t);
  }
}

export async function exchangeToken(apiKey: string): Promise<{ token: string; exp: number }> {
  const cached = tokenCache.get(apiKey);
  if (cached && cached.exp - Date.now() / 1000 > 3600) return cached;
  const res = await http(`${GARMIN_BASE}/personalapitoken-service/personal-api/personal-api-key/token`, {
    method: "POST",
    headers: { Authorization: `ApiKey ${apiKey}`, Accept: "*/*" },
  });
  if (res.status === 401 || res.status === 403) throw new GarminError("invalid_key", "Garmin didn't accept that key. It may be mistyped, deleted, or expired.");
  if (res.status === 429) throw new GarminError("rate_limited", "Garmin is limiting requests. Try again later.");
  if (!res.ok) throw new GarminError("unavailable", `Garmin returned an error (${res.status}).`);
  const token = (await res.text()).trim().replace(/^"|"$/g, "");
  let exp = Date.now() / 1000 + 23 * 3600;
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    if (typeof payload.exp === "number") exp = payload.exp;
  } catch {
    /* keep default */
  }
  const out = { token, exp };
  tokenCache.set(apiKey, out);
  return out;
}

async function getJson(token: string, path: string): Promise<unknown> {
  const res = await http(`${GARMIN_BASE}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  if (res.status === 401) throw new GarminError("expired", "Garmin access expired. Reconnect with a new key.");
  if (res.status === 429) throw new GarminError("rate_limited", "Garmin is limiting requests. Try again later.");
  if (res.status === 404) return null;
  if (!res.ok) throw new GarminError("unavailable", `Garmin returned an error (${res.status}).`);
  return res.json().catch(() => null);
}

// ---- tolerant parsing -----------------------------------------------------------------
type Obj = Record<string, unknown>;
const pickNum = (o: Obj, keys: string[]): number | null => {
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
};
const pickStr = (o: Obj, keys: string[]): string | null => {
  for (const k of keys) if (typeof o[k] === "string" && o[k]) return o[k] as string;
  return null;
};
const arrayFrom = (j: unknown, keys: string[]): Obj[] => {
  if (Array.isArray(j)) return j as Obj[];
  if (j && typeof j === "object") for (const k of keys) if (Array.isArray((j as Obj)[k])) return (j as Obj)[k] as Obj[];
  return [];
};

/** Read a number at a dotted path ("calories.burnedActive"), or any of several flat names. */
const pathNum = (o: Obj, paths: string[]): number | null => {
  for (const p of paths) {
    let cur: unknown = o;
    for (const k of p.split(".")) cur = cur && typeof cur === "object" ? (cur as Obj)[k] : undefined;
    if (typeof cur === "number" && Number.isFinite(cur)) return cur;
    if (typeof cur === "string" && cur.trim() !== "" && Number.isFinite(Number(cur))) return Number(cur);
  }
  return null;
};

/**
 * Daily summaries. Verified response shape (Personal API, 2026-11):
 *   { data: [{ calendarDate, includesActivityData,
 *              calories: { burnedResting, burnedActive, burnedTotal },
 *              movement: { steps: { value, goal, distanceInMeters } },
 *              intensityMinutes: { moderate, vigorous, goal }, ... }] }
 * Older flat field names are still accepted.
 */
export function parseDailies(j: unknown): DayRow[] {
  return arrayFrom(j, ["data", "dailies", "summaries"])
    .map((d): DayRow | null => {
      const date = pickStr(d, ["calendarDate", "summaryDate", "date"]);
      if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date)) return null;
      const meters = pathNum(d, ["movement.steps.distanceInMeters", "totalDistanceMeters", "distanceInMeters", "totalDistance"]);
      const activeSec = pathNum(d, ["activeTimeInSeconds", "activeSeconds"]);
      const mod = pathNum(d, ["intensityMinutes.moderate", "moderateIntensityMinutes", "moderateIntensityDurationInMinutes"]);
      const vig = pathNum(d, ["intensityMinutes.vigorous", "vigorousIntensityMinutes", "vigorousIntensityDurationInMinutes"]);
      const active = pathNum(d, ["calories.burnedActive", "activeKilocalories", "activeCalories", "activeKiloCalories"]);
      const bmr = pathNum(d, ["calories.burnedResting", "bmrKilocalories", "bmrCalories", "restingKilocalories"]);
      const total = pathNum(d, ["calories.burnedTotal", "totalKilocalories", "totalCalories"]);
      const window = d.wellnessChronology && typeof d.wellnessChronology === "object" ? (d.wellnessChronology as Obj) : null;
      return {
        date: date.slice(0, 10),
        active_kcal: active,
        resting_kcal: bmr,
        total_kcal: total ?? (active !== null && bmr !== null ? active + bmr : null),
        steps: pathNum(d, ["movement.steps.value", "totalSteps", "steps"]),
        exercise_min: mod !== null || vig !== null ? (mod ?? 0) + (vig ?? 0) : activeSec !== null ? activeSec / 60 : null,
        distance_km: meters !== null ? meters / 1000 : null,
        metadata: { through: typeof window?.endTimestampLocal === "string" ? window.endTimestampLocal : null },
      };
    })
    .filter((x): x is DayRow => Boolean(x));
}

export function parseWeights(j: unknown): WeightRow[] {
  const out: WeightRow[] = [];
  const visit = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    const o = node as Obj;
    const w = pickNum(o, ["weight"]);
    const id = o.samplePk ?? o.id ?? o.weightPk;
    const ts = pickNum(o, ["timestampGMT", "date", "timestamp"]) ?? (typeof o.calendarDate === "string" ? Date.parse(`${o.calendarDate}T08:00:00Z`) : null);
    if (w !== null && ts !== null) {
      const kg = w > 1000 ? w / 1000 : w; // Garmin commonly reports grams
      out.push({ external_id: String(id ?? `${ts}-${w}`), measured_at: new Date(ts > 1e12 ? ts : ts * 1000).toISOString(), weight_kg: kg });
    }
    Object.values(o).forEach((v) => typeof v === "object" && visit(v));
  };
  visit(j);
  return out;
}

const TYPE_MAP: Array<[RegExp, string]> = [
  [/run/i, "running"],
  [/walk/i, "walking"],
  [/hik/i, "hiking"],
  [/cycl|bik|ride/i, "cycling"],
  [/swim/i, "swimming"],
  [/strength|weight|lift/i, "strength"],
  [/hiit|interval/i, "hiit"],
  [/ellipt/i, "elliptical"],
  [/row/i, "rowing"],
  [/tennis|soccer|basket|golf|pickle|sport/i, "sports"],
];

export function parseActivities(j: unknown): WorkoutRow[] {
  return arrayFrom(j, ["activities", "data", "activityList"])
    .map((a): WorkoutRow | null => {
      const id = a.activityId ?? a.summaryId;
      const typeKey = typeof a.activityType === "object" && a.activityType ? pickStr(a.activityType as Obj, ["typeKey", "key"]) : pickStr(a, ["activityType", "typeKey"]);
      const startGmt = pickStr(a, ["startTimeGMT", "startTimeGmt"]);
      const startSec = pickNum(a, ["startTimeInSeconds"]);
      const started = startGmt ? new Date(startGmt.replace(" ", "T") + (startGmt.endsWith("Z") ? "" : "Z")) : startSec ? new Date(startSec * 1000) : null;
      if (!id || !started || Number.isNaN(started.getTime())) return null;
      const dur = pickNum(a, ["duration", "durationInSeconds", "movingDuration"]);
      const dist = pickNum(a, ["distance", "distanceInMeters"]);
      // Garmin gives the local start time of the activity itself — the right calendar day even when travelling.
      const localStart = pickStr(a, ["startTimeLocal"]);
      return {
        external_id: String(id),
        local_date: localStart && /^\d{4}-\d{2}-\d{2}/.test(localStart) ? localStart.slice(0, 10) : undefined,
        activity: TYPE_MAP.find(([re]) => re.test(typeKey ?? ""))?.[1] ?? "other",
        started_at: started.toISOString(),
        duration_min: dur !== null ? dur / 60 : null,
        distance_km: dist !== null ? dist / 1000 : null,
        // Per-activity "calories" are gross (include resting energy); the adjustment engine nets them.
        calories: pickNum(a, ["calories", "activeKilocalories"]),
      };
    })
    .filter((x): x is WorkoutRow => Boolean(x));
}

/** Validate a key by exchanging it for a token (no data stored). */
export async function validateKey(apiKey: string) {
  await exchangeToken(apiKey);
}

/** Bump to re-import history once after a parser fix (no reconnect needed). */
export const GARMIN_PARSER_VERSION = 2;
const BACKFILL_DAYS = 90;

async function fetchActivities(token: string, start: string, end: string): Promise<unknown[]> {
  const out: unknown[] = [];
  for (let page = 0; page < 5; page++) {
    const j = await getJson(token, `/activitylist-service/activities/search/activities?start=${page * 100}&limit=100&startDate=${start}&endDate=${end}`).catch(() => null);
    const rows = arrayFrom(j, ["activities", "data", "activityList"]);
    out.push(...rows);
    if (rows.length < 100) break;
  }
  return out;
}

/** Sync one user's Garmin data. `days` of history (30 on connect, 3 for routine syncs; 90 once after a parser upgrade). */
export async function syncGarmin(userId: string, days = 3) {
  const admin = createAdminClient();
  const { data: integ } = await admin.from("health_integrations").select("*").eq("user_id", userId).eq("provider", "garmin").maybeSingle();
  if (!integ || !integ.encrypted_credentials || integ.status === "disconnected") throw new GarminError("invalid_key", "Garmin isn't connected.");
  const { data: profile } = await admin.from("profiles").select("timezone").eq("id", userId).single();
  const tz = profile?.timezone ?? "UTC";
  await admin.from("health_integrations").update({ last_attempt_at: new Date().toISOString() }).eq("id", integ.id);
  try {
    const apiKey = decrypt(integ.encrypted_credentials);
    const { token } = await exchangeToken(apiKey);
    const caps = (integ.capabilities ?? {}) as { parser?: number };
    const backfill = caps.parser !== GARMIN_PARSER_VERSION;
    const span = backfill ? Math.max(days, BACKFILL_DAYS) : days;
    const end = todayIn(tz);
    const start = addDaysIso(end, -(span - 1));
    const [dailies, weights, activities] = await Promise.all([
      getJson(token, `/usersummary-service/v2/dailysummaries?startDate=${start}&endDate=${end}`),
      getJson(token, `/weight-service/weight/range/${start}/${end}?includeAll=true`).catch(() => null),
      fetchActivities(token, start, end),
    ]);
    const dayRows = parseDailies(dailies);
    const workoutRows = parseActivities(activities);
    const res = await ingest({
      userId,
      provider: "garmin",
      integrationId: integ.id,
      timezone: tz,
      snapshotAt: new Date(),
      days: dayRows,
      weights: parseWeights(weights),
      workouts: workoutRows,
    });
    // Record what Garmin actually provides for this account (shown in the app; never fabricated).
    const has = (k: keyof DayRow) => dayRows.some((r) => r[k] !== null && r[k] !== undefined);
    await admin
      .from("health_integrations")
      .update({
        capabilities: {
          parser: GARMIN_PARSER_VERSION,
          activeKcal: has("active_kcal"),
          restingKcal: has("resting_kcal"),
          steps: has("steps"),
          workouts: workoutRows.length > 0 || Boolean((caps as Record<string, unknown>).workouts),
          workoutCalories: workoutRows.some((w) => w.calories !== null) || Boolean((caps as Record<string, unknown>).workoutCalories),
          backfilledAt: backfill ? new Date().toISOString() : ((caps as Record<string, unknown>).backfilledAt ?? null),
        },
      })
      .eq("id", integ.id);
    return { ...res, backfill };
  } catch (e) {
    const err = e instanceof GarminError ? e : new GarminError("unexpected", "Garmin sync failed.");
    await logSyncError(userId, integ.id, "garmin", err.message);
    if (err.kind === "invalid_key" || err.kind === "expired") await admin.from("health_integrations").update({ status: "error" }).eq("id", integ.id);
    throw err;
  }
}
