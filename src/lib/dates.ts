import { TZDate } from "@date-fns/tz";
import { addDays, format, parseISO, startOfWeek } from "date-fns";
import type { MealType } from "./nutrition/types";

/** "YYYY-MM-DD" for an instant in the given IANA time zone. */
export function localDateOf(instant: Date | string, timeZone: string): string {
  const d = new TZDate(typeof instant === "string" ? new Date(instant) : instant, timeZone);
  return format(d, "yyyy-MM-dd");
}

export function todayIn(timeZone: string): string {
  return localDateOf(new Date(), timeZone);
}

/** Local hour (0–23) of an instant in a time zone. */
export function localHourOf(instant: Date | string, timeZone: string): number {
  const d = new TZDate(typeof instant === "string" ? new Date(instant) : instant, timeZone);
  return d.getHours();
}

/**
 * Build a UTC instant for a local calendar date + local time in a time zone.
 * DST-safe: uses the zone's offset on that date.
 */
export function zonedDateTimeToUtc(localDate: string, time: string, timeZone: string): Date {
  const [y, m, d] = localDate.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return new Date(new TZDate(y, m - 1, d, hh, mm, 0, timeZone).getTime());
}

/** Logged time for a selected date: now (if today) or the current clock time on that date. */
export function loggedAtForDate(localDate: string, timeZone: string): Date {
  const now = new Date();
  if (localDate === todayIn(timeZone)) return now;
  const t = new TZDate(now, timeZone);
  return zonedDateTimeToUtc(localDate, `${t.getHours()}:${t.getMinutes()}`, timeZone);
}

export function mealTypeForHour(hour: number): MealType {
  if (hour >= 4 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 15) return "lunch";
  if (hour >= 17 && hour < 22) return "dinner";
  return "snack";
}

export function addDaysIso(date: string, days: number): string {
  return format(addDays(parseISO(date), days), "yyyy-MM-dd");
}

/** Monday-based week start for an ISO date. */
export function weekStartOf(date: string): string {
  return format(startOfWeek(parseISO(date), { weekStartsOn: 1 }), "yyyy-MM-dd");
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86_400_000);
}

export function dateRange(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDaysIso(d, 1)) out.push(d);
  return out;
}

export function dayOfWeek(date: string): number {
  return parseISO(date).getDay();
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function formatTime(instant: string, timeZone: string): string {
  return format(new TZDate(new Date(instant), timeZone), "h:mm a");
}

export function prettyDate(date: string): string {
  return format(parseISO(date), "EEE, MMM d");
}
