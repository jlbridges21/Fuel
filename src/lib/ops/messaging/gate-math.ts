/**
 * Pure helpers for the marketing send gate: rolling 7-day frequency caps and
 * quiet hours in the user's own timezone. Unit-tested.
 */
export const WEEK_MS = 7 * 86_400_000;
export const DEFAULT_TIMEZONE = "America/Chicago";

export function validTimezone(tz: string | null | undefined): string {
  if (!tz) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

interface Wall {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/** Wall-clock time of an instant in a timezone. */
export function wallTime(at: Date, tz: string): Wall {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour") % 24, minute: get("minute"), second: get("second") };
}

/** Offset (ms) of a timezone at an instant: wall time minus UTC. */
function offsetMs(at: Date, tz: string): number {
  const w = wallTime(at, tz);
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) - Math.floor(at.getTime() / 1000) * 1000;
}

/** The instant a given local wall time happens in tz (DST-aware; gaps move forward). */
export function zonedToUtc(year: number, month: number, day: number, hour: number, tz: string): Date {
  const guess = Date.UTC(year, month - 1, day, hour, 0, 0);
  let t = guess - offsetMs(new Date(guess), tz);
  // Re-check once: the offset may differ on the other side of a DST change.
  const second = guess - offsetMs(new Date(t), tz);
  if (second !== t) t = second;
  return new Date(t);
}

/** Is the local hour inside the allowed window [startHour, endHour)? Supports overnight windows. */
export function inAllowedWindow(localHour: number, startHour: number, endHour: number): boolean {
  if (startHour === endHour) return true;
  if (startHour < endHour) return localHour >= startHour && localHour < endHour;
  return localHour >= startHour || localHour < endHour;
}

/**
 * Next instant sends are allowed for a user in `tz`. Returns `now` itself
 * when it is already inside the window.
 */
export function nextAllowedTime(now: Date, tz: string, startHour: number, endHour: number): Date {
  const zone = validTimezone(tz);
  const w = wallTime(now, zone);
  if (inAllowedWindow(w.hour, startHour, endHour)) return now;
  // Today's start if we're before it, otherwise tomorrow's.
  let target = zonedToUtc(w.year, w.month, w.day, startHour % 24, zone);
  if (target.getTime() <= now.getTime()) {
    const next = new Date(Date.UTC(w.year, w.month - 1, w.day + 1));
    target = zonedToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), startHour % 24, zone);
  }
  return target;
}

export type GateDecision = { allowed: true } | { allowed: false; reason: "capped" | "quiet_hours"; retryAt: Date };

/**
 * Cap first (a capped send waits until the oldest counted message leaves the
 * 7-day window), then quiet hours (retry when the window next opens).
 */
export function decideGate(input: {
  now: Date;
  sentInWindow: number;
  oldestInWindow: Date | null;
  cap: number;
  timezone: string | null | undefined;
  quietHours: { startHour: number; endHour: number };
}): GateDecision {
  const { now, quietHours } = input;
  const tz = validTimezone(input.timezone);
  if (input.sentInWindow >= input.cap) {
    const base = input.oldestInWindow ? new Date(input.oldestInWindow.getTime() + WEEK_MS + 1000) : new Date(now.getTime() + WEEK_MS);
    const freeAt = base.getTime() > now.getTime() ? base : new Date(now.getTime() + 60_000);
    return { allowed: false, reason: "capped", retryAt: nextAllowedTime(freeAt, tz, quietHours.startHour, quietHours.endHour) };
  }
  const next = nextAllowedTime(now, tz, quietHours.startHour, quietHours.endHour);
  if (next.getTime() !== now.getTime()) return { allowed: false, reason: "quiet_hours", retryAt: next };
  return { allowed: true };
}

/* ---- Broadcast exclusion helpers (mirror ops_broadcast_estimate in SQL) ---- */

export type ExclusionReason = "disabled" | "suppressed" | "unsubscribed" | "no_email" | "no_push" | "capped";

export interface RecipientFlags {
  disabled: boolean;
  hasEmail: boolean;
  suppressed: boolean;
  optIn: boolean;
  pushEnabled: boolean;
  /** Marketing messages on this channel in the last 7 days. */
  recentMarketing: number;
}

/** Why a member would not get a broadcast (first matching reason), or null if they would. */
export function exclusionFor(f: RecipientFlags, b: { channel: "email" | "push"; category: "marketing" | "transactional"; applyCaps: boolean; cap: number }): ExclusionReason | null {
  if (f.disabled) return "disabled";
  if (b.channel === "email") {
    if (!f.hasEmail) return "no_email";
    if (f.suppressed) return "suppressed";
    if (b.category === "marketing" && !f.optIn) return "unsubscribed";
  } else if (!f.pushEnabled) return "no_push";
  if (b.category === "marketing" && b.applyCaps && f.recentMarketing >= b.cap) return "capped";
  return null;
}

export interface BroadcastEstimate {
  segmentTotal: number;
  recipients: number;
  excluded: Record<ExclusionReason, number>;
  excludedTotal: number;
}

export function emptyExclusions(): Record<ExclusionReason, number> {
  return { disabled: 0, suppressed: 0, unsubscribed: 0, no_email: 0, no_push: 0, capped: 0 };
}

export function countExclusions(members: RecipientFlags[], b: Parameters<typeof exclusionFor>[1]): BroadcastEstimate {
  const excluded = emptyExclusions();
  let recipients = 0;
  for (const m of members) {
    const r = exclusionFor(m, b);
    if (r) excluded[r] += 1;
    else recipients += 1;
  }
  return { segmentTotal: members.length, recipients, excluded, excludedTotal: members.length - recipients };
}

/** Normalise the SQL estimate row. */
export function estimateFromRow(row: Partial<Record<"segment_total" | "recipients" | ExclusionReason, number | string | null>> | null): BroadcastEstimate {
  const n = (v: unknown) => Number(v ?? 0) || 0;
  const excluded = emptyExclusions();
  for (const k of Object.keys(excluded) as ExclusionReason[]) excluded[k] = n(row?.[k]);
  const segmentTotal = n(row?.segment_total);
  const recipients = n(row?.recipients);
  return { segmentTotal, recipients, excluded, excludedTotal: Math.max(0, segmentTotal - recipients) };
}
