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

export function parseDailies(j: unknown): DayRow[] {
  return arrayFrom(j, ["data", "dailies", "summaries"])
    .map((d): DayRow | null => {
      const date = pickStr(d, ["calendarDate", "summaryDate", "date"]);
      if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date)) return null;
      const meters = pickNum(d, ["totalDistanceMeters", "distanceInMeters", "totalDistance"]);
      const activeSec = pickNum(d, ["activeTimeInSeconds", "activeSeconds"]);
      const mod = pickNum(d, ["moderateIntensityMinutes", "moderateIntensityDurationInMinutes"]);
      const vig = pickNum(d, ["vigorousIntensityMinutes", "vigorousIntensityDurationInMinutes"]);
      const active = pickNum(d, ["activeKilocalories", "activeCalories", "activeKiloCalories"]);
      const bmr = pickNum(d, ["bmrKilocalories", "bmrCalories", "restingKilocalories"]);
      const total = pickNum(d, ["totalKilocalories", "totalCalories"]);
      return {
        date: date.slice(0, 10),
        active_kcal: active,
        resting_kcal: bmr,
        total_kcal: total ?? (active !== null && bmr !== null ? active + bmr : null),
        steps: pickNum(d, ["totalSteps", "steps"]),
        exercise_min: mod !== null || vig !== null ? (mod ?? 0) + (vig ?? 0) : activeSec !== null ? activeSec / 60 : null,
        distance_km: meters !== null ? meters / 1000 : null,
        metadata: { fields: Object.keys(d).slice(0, 40) },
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
      return {
        external_id: String(id),
        activity: TYPE_MAP.find(([re]) => re.test(typeKey ?? ""))?.[1] ?? "other",
        started_at: started.toISOString(),
        duration_min: dur !== null ? dur / 60 : null,
        distance_km: dist !== null ? dist / 1000 : null,
        calories: pickNum(a, ["activeKilocalories", "calories"]),
      };
    })
    .filter((x): x is WorkoutRow => Boolean(x));
}

/** Validate a key by exchanging it for a token (no data stored). */
export async function validateKey(apiKey: string) {
  await exchangeToken(apiKey);
}

/** Sync one user's Garmin data. `days` of history (30 on connect, 3 for routine syncs). */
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
    const end = todayIn(tz);
    const start = addDaysIso(end, -(days - 1));
    const [dailies, weights, activities] = await Promise.all([
      getJson(token, `/usersummary-service/v2/dailysummaries?startDate=${start}&endDate=${end}`),
      getJson(token, `/weight-service/weight/range/${start}/${end}?includeAll=true`).catch(() => null),
      getJson(token, `/activitylist-service/activities/search/activities?start=0&limit=40&startDate=${start}&endDate=${end}`).catch(() => null),
    ]);
    const res = await ingest({
      userId,
      provider: "garmin",
      integrationId: integ.id,
      timezone: tz,
      snapshotAt: new Date(),
      days: parseDailies(dailies),
      weights: parseWeights(weights),
      workouts: parseActivities(activities),
    });
    return res;
  } catch (e) {
    const err = e instanceof GarminError ? e : new GarminError("unexpected", "Garmin sync failed.");
    await logSyncError(userId, integ.id, "garmin", err.message);
    if (err.kind === "invalid_key" || err.kind === "expired") await admin.from("health_integrations").update({ status: "error" }).eq("id", integ.id);
    throw err;
  }
}
