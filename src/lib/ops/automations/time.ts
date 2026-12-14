/** Time-zone helpers with no dependencies (Intl only). Pure. */

function safeTz(tz: string | null | undefined): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

/** Wall-clock parts of `date` in `tz`. */
export function localParts(date: Date, tz: string): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: safeTz(tz),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts: Record<string, number> = {};
  for (const p of fmt.formatToParts(date)) if (p.type !== "literal") parts[p.type] = Number(p.value);
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour % 24, minute: parts.minute, second: parts.second };
}

/** Offset (ms) of tz from UTC at `date`: local wall time − UTC. */
export function tzOffsetMs(date: Date, tz: string): number {
  const p = localParts(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** The UTC instant of a local wall-clock time in tz (DST-safe to the minute). */
export function zonedTimeToUtc(year: number, month: number, day: number, hour: number, minute: number, tz: string): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  let t = guess - tzOffsetMs(new Date(guess), tz);
  // Re-check once: the offset can differ on the other side of a DST change.
  const off2 = tzOffsetMs(new Date(t), tz);
  t = guess - off2;
  return new Date(t);
}

/** Next occurrence of hour:minute local time in tz strictly after `after`. */
export function nextLocalTime(after: Date, tz: string, hour: number, minute: number): Date {
  const p = localParts(after, tz);
  let candidate = zonedTimeToUtc(p.year, p.month, p.day, hour, minute, tz);
  if (candidate.getTime() <= after.getTime()) {
    // Tomorrow (local calendar): step from noon UTC of that date to avoid DST edges.
    const next = new Date(Date.UTC(p.year, p.month - 1, p.day + 1, 12));
    candidate = zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), hour, minute, tz);
  }
  return candidate;
}
