/**
 * Monthly business report: month parsing and the list of available months.
 * Pure (no I/O). Months are calendar months in UTC.
 */
import type { ResolvedRange } from "../range";

export interface ReportMonth extends ResolvedRange {
  /** "YYYY-MM" */
  key: string;
  year: number;
  month: number;
  /** "December 2026" */
  title: string;
  /** "YYYY-MM" of the month before. */
  prevKey: string;
  /** The current month (numbers so far; end = now). */
  isCurrent: boolean;
}

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const pad = (n: number) => String(n).padStart(2, "0");

export function monthKey(year: number, month: number): string {
  return `${year}-${pad(month)}`;
}

export function monthTitle(year: number, month: number): string {
  return new Date(Date.UTC(year, month - 1, 15)).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

/**
 * "2026-11" → the month's range (start inclusive, end exclusive) and the
 * previous month. Null when malformed, before 2020 or in the future. For the
 * current month the end is `now` and the previous period has the same length
 * (like the dashboards' "This month").
 */
export function parseReportMonth(input: string | null | undefined, now = new Date()): ReportMonth | null {
  const m = MONTH_RE.exec((input ?? "").trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (year < 2020) return null;
  const curY = now.getUTCFullYear();
  const curM = now.getUTCMonth() + 1;
  if (year > curY || (year === curY && month > curM)) return null;
  const isCurrent = year === curY && month === curM;
  const startMs = Date.UTC(year, month - 1, 1);
  const fullEnd = Date.UTC(year, month, 1);
  const endMs = isCurrent ? now.getTime() : fullEnd;
  const prevStartMs = Date.UTC(year, month - 2, 1);
  const prevEndMs = isCurrent ? Math.min(startMs, prevStartMs + (endMs - startMs)) : startMs;
  const prev = new Date(prevStartMs);
  return {
    key: monthKey(year, month),
    year,
    month,
    title: monthTitle(year, month),
    prevKey: monthKey(prev.getUTCFullYear(), prev.getUTCMonth() + 1),
    isCurrent,
    start: new Date(startMs).toISOString(),
    end: new Date(endMs).toISOString(),
    prevStart: new Date(prevStartMs).toISOString(),
    prevEnd: new Date(prevEndMs).toISOString(),
    days: Math.max(1, Math.ceil((endMs - startMs) / 86_400_000)),
    label: isCurrent ? `${monthTitle(year, month)} (so far)` : monthTitle(year, month),
  };
}

export interface ReportMonthListItem {
  key: string;
  title: string;
  isCurrent: boolean;
}

/**
 * Months from the first account's month to last month (newest first), with
 * "this month so far" on top. At most `max` entries.
 */
export function listReportMonths(firstCreatedAt: string | null | undefined, now = new Date(), max = 120): ReportMonthListItem[] {
  const curY = now.getUTCFullYear();
  const curM = now.getUTCMonth() + 1;
  const first = firstCreatedAt ? new Date(firstCreatedAt) : null;
  const firstIdx = first && !Number.isNaN(first.getTime()) ? first.getUTCFullYear() * 12 + first.getUTCMonth() : curY * 12 + curM - 1;
  const out: ReportMonthListItem[] = [{ key: monthKey(curY, curM), title: `${monthTitle(curY, curM)} (so far)`, isCurrent: true }];
  for (let idx = curY * 12 + curM - 2; idx >= Math.max(firstIdx, 2020 * 12) && out.length < max; idx--) {
    const y = Math.floor(idx / 12);
    const mo = (idx % 12) + 1;
    out.push({ key: monthKey(y, mo), title: monthTitle(y, mo), isCurrent: false });
  }
  return out;
}

/** Whole months between `month` (YYYY-MM) and the current UTC month (0 = this month). */
export function monthsAgo(key: string, now = new Date()): number {
  const m = MONTH_RE.exec(key);
  if (!m) return 0;
  return now.getUTCFullYear() * 12 + now.getUTCMonth() - (Number(m[1]) * 12 + Number(m[2]) - 1);
}
