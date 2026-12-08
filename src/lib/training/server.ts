import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError, type Profile } from "../api";
import { addDaysIso, todayIn } from "../dates";
import { decrypt, encrypt, sha256 } from "../health/crypto";
import { EMPTY_TRAINING_DAY, isLongRun, type TrainingDay } from "../nutrition/fueling";
import { createAdminClient } from "../supabase/server";
import { parseTrainingCalendar, type CalendarSession } from "./ical";

/** How far ahead (and back) the feed is read. */
const DAYS_AHEAD = 28;
const MAX_BYTES = 2_000_000;
/** Opening the app re-reads the feed at most this often. Runna updates its feed every few hours. */
const SYNC_EVERY_MS = 3 * 3_600_000;

export interface TrainingPrefs {
  /** Weekdays (0 = Sunday) the user usually lifts. */
  liftDays: number[];
  /** Shift carbs/protein around training (default on). */
  macros: boolean;
}

export function trainingPrefs(profile: Pick<Profile, "preferences">): TrainingPrefs {
  const t = (profile.preferences?.training ?? {}) as Partial<TrainingPrefs>;
  return {
    liftDays: Array.isArray(t.liftDays) ? t.liftDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [],
    macros: t.macros !== false,
  };
}

// ---------------------------------------------------------------- fetching

function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:127.") || v.startsWith("::ffff:10.") || v.startsWith("::ffff:192.168.");
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/** Local test stack only: the e2e calendar fixture is served from 127.0.0.1. Never in production. */
const allowLocal = () => process.env.NODE_ENV !== "production" && process.env.FUEL_ALLOW_LOCAL_CALENDAR === "1";

/** Accepts https:// and webcal:// links; returns the https URL to fetch. */
export function normalizeFeedUrl(input: string): URL {
  const raw = input.trim().replace(/^webcals?:\/\//i, "https://");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, "bad_url", "That doesn't look like a calendar link. Copy the whole link from Runna and paste it here.");
  }
  if (url.protocol !== "https:" && !(allowLocal() && url.protocol === "http:")) throw new HttpError(400, "bad_url", "Calendar links must start with https:// or webcal://.");
  if (url.username || url.password) throw new HttpError(400, "bad_url", "That calendar link isn't supported.");
  return url;
}

async function assertPublicHost(url: URL) {
  if (allowLocal()) return;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) throw new HttpError(400, "bad_url", "That calendar link isn't reachable.");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new HttpError(400, "unreachable", "Fuel couldn't reach that calendar. Check the link and try again.");
  if (addrs.some((a) => isPrivateAddress(a.address))) throw new HttpError(400, "bad_url", "That calendar link isn't reachable.");
}

/** Download a calendar feed safely: public hosts only, ≤ 3 redirects, 10 s, 2 MB. */
export async function fetchFeed(input: string): Promise<string> {
  let url = normalizeFeedUrl(input);
  for (let hop = 0; hop < 4; hop++) {
    await assertPublicHost(url);
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(10_000), headers: { Accept: "text/calendar, text/plain;q=0.8, */*;q=0.5", "User-Agent": "Fuel calendar reader" } }).catch(() => {
      throw new HttpError(400, "unreachable", "Fuel couldn't reach that calendar. Check the link and try again.");
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = normalizeFeedUrl(new URL(res.headers.get("location")!, url).toString());
      continue;
    }
    if (res.status === 404 || res.status === 410) throw new HttpError(400, "feed_gone", "That calendar link no longer works. In Runna, copy the calendar link again and paste it here.");
    if (!res.ok) throw new HttpError(400, "unreachable", `The calendar didn't respond (error ${res.status}). Try again later.`);
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > MAX_BYTES) throw new HttpError(400, "too_large", "That calendar is too large to read.");
    const reader = res.body?.getReader();
    if (!reader) throw new HttpError(400, "unreachable", "The calendar was empty.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        throw new HttpError(400, "too_large", "That calendar is too large to read.");
      }
      chunks.push(value);
    }
    return new TextDecoder().decode(Buffer.concat(chunks));
  }
  throw new HttpError(400, "unreachable", "That calendar link redirects too many times.");
}

function readSessions(ics: string, timeZone: string): CalendarSession[] {
  const today = todayIn(timeZone);
  try {
    return parseTrainingCalendar(ics, { timeZone, fromDate: addDaysIso(today, -1), toDate: addDaysIso(today, DAYS_AHEAD) });
  } catch {
    throw new HttpError(400, "not_calendar", "That link isn't a calendar. In Runna, use the link under Connect Calendar → Other Calendar.");
  }
}

async function storeSessions(userId: string, sessions: CalendarSession[]) {
  const admin = createAdminClient();
  await admin.from("training_sessions").delete().eq("user_id", userId).eq("source", "calendar");
  if (!sessions.length) return;
  const rows = sessions.map((s) => ({
    user_id: userId,
    source: "calendar",
    uid: s.uid,
    local_date: s.date,
    start_at: s.startAt,
    title: s.title,
    kind: s.kind,
    distance_km: s.distanceKm,
    duration_min: s.durationMin,
    is_long: s.isLong,
  }));
  const { error } = await admin.from("training_sessions").upsert(rows, { onConflict: "user_id,source,uid,local_date", ignoreDuplicates: true });
  if (error) throw new HttpError(500, "store_failed", "Couldn't save your training plan. Please try again.");
}

// ---------------------------------------------------------------- connect / sync

export async function connectCalendar(profile: Profile, url: string, provider: "runna" | "ical") {
  const normalized = normalizeFeedUrl(url).toString();
  const sessions = readSessions(await fetchFeed(normalized), profile.timezone);
  const now = new Date().toISOString();
  const { error } = await createAdminClient()
    .from("training_calendars")
    .upsert({ user_id: profile.id, provider, encrypted_url: encrypt(normalized), url_hash: sha256(normalized), status: "connected", last_synced_at: now, last_error: null, updated_at: now });
  if (error) throw new HttpError(500, "store_failed", "Couldn't save your calendar. Please try again.");
  await storeSessions(profile.id, sessions);
  return { sessions: sessions.length, upcoming: sessions.filter((s) => s.kind !== "other").length };
}

export async function disconnectCalendar(userId: string) {
  const admin = createAdminClient();
  await admin.from("training_sessions").delete().eq("user_id", userId).eq("source", "calendar");
  await admin.from("training_calendars").delete().eq("user_id", userId);
}

/** Re-read a user's feed (if connected and due, or when forced). Never throws. */
export async function syncCalendar(userId: string, timeZone: string, opts: { force?: boolean } = {}): Promise<{ synced: boolean; error?: string }> {
  const admin = createAdminClient();
  const { data: cal } = await admin.from("training_calendars").select("encrypted_url, last_synced_at").eq("user_id", userId).maybeSingle();
  if (!cal) return { synced: false };
  if (!opts.force && cal.last_synced_at && Date.now() - Date.parse(cal.last_synced_at) < SYNC_EVERY_MS) return { synced: false };
  const now = new Date().toISOString();
  try {
    const sessions = readSessions(await fetchFeed(decrypt(cal.encrypted_url)), timeZone);
    await storeSessions(userId, sessions);
    await admin.from("training_calendars").update({ status: "connected", last_synced_at: now, last_error: null, updated_at: now }).eq("user_id", userId);
    return { synced: true };
  } catch (e) {
    const msg = e instanceof HttpError ? e.message : "Couldn't read your calendar.";
    await admin.from("training_calendars").update({ status: "error", last_synced_at: now, last_error: msg.slice(0, 300), updated_at: now }).eq("user_id", userId);
    return { synced: false, error: msg };
  }
}

/** Daily job: refresh every connected calendar. */
export async function syncAllCalendars(limit = 200) {
  const admin = createAdminClient();
  const { data } = await admin.from("training_calendars").select("user_id").limit(limit);
  let n = 0;
  for (const row of data ?? []) {
    const { data: p } = await admin.from("profiles").select("timezone, status").eq("id", row.user_id).maybeSingle();
    if (!p || p.status !== "active") continue;
    if ((await syncCalendar(row.user_id, p.timezone, { force: true })).synced) n++;
  }
  return n;
}

// ---------------------------------------------------------------- training days

const WEEKDAY = (date: string) => new Date(date + "T12:00:00Z").getUTCDay();
const fmtKm = (km: number, units: "imperial" | "metric") => (units === "imperial" ? `${Math.round((km / 1.609344) * 10) / 10} mi` : `${Math.round(km * 10) / 10} km`);

export interface WorkoutLike {
  local_date: string;
  activity: string;
  status: string;
  excluded?: boolean;
  distance_km: number | null;
  duration_min: number | null;
}

/**
 * Training per date for [start, end + 1] (tomorrow is needed for "long run
 * tomorrow"): calendar sessions, the weekly lifting schedule, and Fuel's own
 * planned or completed workouts.
 */
export async function trainingDays(
  supabase: SupabaseClient,
  profile: Pick<Profile, "preferences" | "units">,
  start: string,
  end: string,
  workouts: WorkoutLike[],
): Promise<Map<string, TrainingDay>> {
  const prefs = trainingPrefs(profile);
  const out = new Map<string, TrainingDay>();
  if (!prefs.macros) return out;
  const last = addDaysIso(end, 1);
  const day = (d: string) => {
    let t = out.get(d);
    if (!t) out.set(d, (t = { ...EMPTY_TRAINING_DAY, labels: [] }));
    return t;
  };
  const { data: sessions } = await supabase.from("training_sessions").select("local_date, title, kind, distance_km, duration_min, is_long").gte("local_date", start).lte("local_date", last).limit(500);
  for (const s of sessions ?? []) {
    const t = day(s.local_date);
    if (s.kind === "run") {
      t.run = true;
      if (s.is_long) t.longRun = true;
      t.labels.push(s.title);
    } else if (s.kind === "strength") {
      t.lift = true;
      t.labels.push(s.title);
    }
  }
  for (let d = start; d <= last; d = addDaysIso(d, 1)) {
    if (prefs.liftDays.includes(WEEKDAY(d))) {
      const t = day(d);
      if (!t.lift) t.labels.push("Lifting (weekly schedule)");
      t.lift = true;
    }
  }
  for (const w of workouts) {
    if (w.local_date < start || w.local_date > last || w.excluded || w.status === "cancelled") continue;
    if (w.activity === "strength") {
      const t = day(w.local_date);
      if (!t.lift) t.labels.push("Strength workout");
      t.lift = true;
    } else if (w.activity === "running") {
      const t = day(w.local_date);
      t.run = true;
      if (isLongRun({ distanceKm: w.distance_km, durationMin: w.duration_min }) && !t.longRun) {
        t.longRun = true;
        t.labels.push(`Long run${w.distance_km ? ` · ${fmtKm(w.distance_km, profile.units)}` : ""}`);
      }
    }
  }
  return out;
}
