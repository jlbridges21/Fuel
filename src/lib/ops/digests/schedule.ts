/**
 * Admin digest scheduling: pure functions (no I/O) so they can be unit-tested
 * across time zones and DST changes.
 *
 * Rules
 * - daily: every day at send_hour (local).
 * - weekly: on weekly_day (0 = Sunday … 6 = Saturday) at send_hour (local).
 * - monthly: on the 1st at send_hour (local).
 * - A missed hour (cron didn't run at 08:00) is still sent later the same local
 *   day; a whole missed day is not sent the next day.
 * - Never twice in the same period (compared on local dates, so a repeated
 *   hour when clocks fall back can't double send).
 */
import type { DigestFrequency } from "../notify-config";
import type { ResolvedRange } from "../range";

export interface DigestSchedule {
  digest_frequency: DigestFrequency;
  send_hour: number;
  weekly_day: number;
}

export interface LocalParts {
  year: number;
  month: number; // 1–12
  day: number;
  hour: number;
  minute: number;
  /** 0 = Sunday … 6 = Saturday */
  weekday: number;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const fmtCache = new Map<string, Intl.DateTimeFormat>();

/** A valid IANA zone name, else "UTC". */
export function safeTimeZone(tz: string | null | undefined): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

function formatter(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
    });
    fmtCache.set(tz, f);
  }
  return f;
}

/** Wall-clock parts of an instant in a time zone. */
export function localParts(at: Date, tz: string): LocalParts {
  const parts = Object.fromEntries(formatter(safeTimeZone(tz)).formatToParts(at).map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    weekday: WEEKDAYS[parts.weekday as string] ?? 0,
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM-DD" of an instant in a time zone. */
export function localDateKey(at: Date, tz: string): string {
  const p = localParts(at, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Offset (ms) of the zone from UTC at an instant: local wall time − UTC. */
function zoneOffset(at: number, tz: string): number {
  const p = localParts(new Date(at), tz);
  const floorMinute = Math.floor(at / 60_000) * 60_000;
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - floorMinute;
}

/**
 * The UTC instant of a local wall-clock time. Day overflow is normalised
 * (day 0 = last day of the previous month). A wall time that doesn't exist
 * (spring-forward gap) resolves to the first valid instant after it.
 */
export function zonedToUtc(year: number, month: number, day: number, hour: number, tz: string): Date {
  const zone = safeTimeZone(tz);
  const guess = Date.UTC(year, month - 1, day, hour);
  let ts = guess - zoneOffset(guess, zone);
  const second = guess - zoneOffset(ts, zone);
  if (second !== ts) ts = second;
  return new Date(ts);
}

/** Calendar arithmetic on a local date (no time zone involved). */
function addDays(y: number, m: number, d: number, days: number): { y: number; m: number; d: number } {
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/** Is today (local) a send day for this frequency? */
function isSendDay(s: DigestSchedule, p: LocalParts): boolean {
  if (s.digest_frequency === "daily") return true;
  if (s.digest_frequency === "weekly") return p.weekday === s.weekly_day;
  if (s.digest_frequency === "monthly") return p.day === 1;
  return false;
}

/** First local date of the current period, "YYYY-MM-DD" (today for daily/weekly send days, the 1st for monthly). */
function periodStartKey(s: DigestSchedule, p: LocalParts): string {
  if (s.digest_frequency === "monthly") return `${p.year}-${pad(p.month)}-01`;
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Should this person's digest go out on this (hourly) cron run? */
export function isDigestDue(settings: DigestSchedule, now: Date, timezone: string | null | undefined, lastDigestAt: string | null | undefined): boolean {
  if (!settings || settings.digest_frequency === "off") return false;
  const tz = safeTimeZone(timezone);
  const p = localParts(now, tz);
  if (!isSendDay(settings, p)) return false;
  if (p.hour < settings.send_hour) return false;
  if (lastDigestAt) {
    const last = new Date(lastDigestAt);
    if (!Number.isNaN(last.getTime())) {
      if (last.getTime() > now.getTime()) return false;
      // Already sent in this period (local dates compare lexicographically).
      if (localDateKey(last, tz) >= periodStartKey(settings, p)) return false;
      // Weekly: never two within the same 7-day window (e.g. after changing the weekday).
      if (settings.digest_frequency === "weekly") {
        const t = addDays(p.year, p.month, p.day, -6);
        if (localDateKey(last, tz) >= `${t.y}-${pad(t.m)}-${pad(t.d)}`) return false;
      }
    }
  }
  return true;
}

export interface DigestPeriod extends ResolvedRange {
  frequency: Exclude<DigestFrequency, "off">;
  timezone: string;
  /** "YYYY-MM" for a monthly digest (the month covered), else null. */
  month: string | null;
  /** Stable id of the period, used in idempotency keys. */
  key: string;
}

/**
 * The period a digest sent at `now` covers, in the person's time zone:
 * daily = the previous local day; weekly = the previous 7 local days;
 * monthly = the previous calendar month. Each with the same-length period
 * before it for comparisons.
 */
export function digestPeriod(frequency: Exclude<DigestFrequency, "off">, now: Date, timezone: string | null | undefined): DigestPeriod {
  const tz = safeTimeZone(timezone);
  const p = localParts(now, tz);
  const at = (y: number, m: number, d: number) => zonedToUtc(y, m, d, 0, tz).toISOString();
  let start: string, end: string, prevStart: string, prevEnd: string, label: string;
  let month: string | null = null;
  let days: number;
  if (frequency === "monthly") {
    const cur = { y: p.year, m: p.month };
    const prev = p.month === 1 ? { y: p.year - 1, m: 12 } : { y: p.year, m: p.month - 1 };
    const prev2 = prev.m === 1 ? { y: prev.y - 1, m: 12 } : { y: prev.y, m: prev.m - 1 };
    start = at(prev.y, prev.m, 1);
    end = at(cur.y, cur.m, 1);
    prevStart = at(prev2.y, prev2.m, 1);
    prevEnd = start;
    month = `${prev.y}-${pad(prev.m)}`;
    days = new Date(Date.UTC(prev.y, prev.m, 0)).getUTCDate();
    label = new Date(Date.UTC(prev.y, prev.m - 1, 15)).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  } else {
    days = frequency === "weekly" ? 7 : 1;
    const s = addDays(p.year, p.month, p.day, -days);
    const ps = addDays(p.year, p.month, p.day, -2 * days);
    start = at(s.y, s.m, s.d);
    end = at(p.year, p.month, p.day);
    prevStart = at(ps.y, ps.m, ps.d);
    prevEnd = start;
    const dLabel = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d, 12)).toLocaleString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    if (frequency === "daily") {
      label = new Date(Date.UTC(s.y, s.m - 1, s.d, 12)).toLocaleString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
    } else {
      const last = addDays(p.year, p.month, p.day, -1);
      label = `${dLabel(s.y, s.m, s.d)} – ${dLabel(last.y, last.m, last.d)}`;
    }
  }
  return { frequency, timezone: tz, start, end, prevStart, prevEnd, days, label, month, key: `${frequency}:${start.slice(0, 13)}:${end.slice(0, 13)}` };
}
