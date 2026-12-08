/**
 * Minimal iCalendar (RFC 5545) reader for training-plan feeds such as Runna's
 * calendar sync. Pure: no I/O. Reads VEVENTs, turns each into a dated session
 * (run / strength / other) with distance and duration when they're written in
 * the title or description. Recurring rules are ignored — plan feeds list each
 * session as its own event.
 */
import { classifySession, isLongRun } from "../nutrition/fueling";

export interface CalendarSession {
  uid: string;
  /** Local date (yyyy-mm-dd) in the user's time zone. */
  date: string;
  /** ISO start time, or null for all-day events. */
  startAt: string | null;
  title: string;
  kind: "run" | "strength" | "other";
  distanceKm: number | null;
  durationMin: number | null;
  isLong: boolean;
}

/** Unfold folded lines (RFC 5545 §3.1) and split into raw "NAME;PARAMS:VALUE" lines. */
function unfold(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\n[ \t]/g, "")
    .split("\n")
    .filter(Boolean);
}

function unescapeText(v: string): string {
  return v.replace(/\\n/gi, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\").trim();
}

function localDate(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
}

/** Parse a DTSTART value into a local date and optional instant. */
function parseStart(params: string, value: string, timeZone: string): { date: string; startAt: string | null } | null {
  const v = value.trim();
  const d = v.match(/^(\d{4})(\d{2})(\d{2})/);
  if (!d) return null;
  const date = `${d[1]}-${d[2]}-${d[3]}`;
  if (/VALUE=DATE(?!-)/i.test(params) || /^\d{8}$/.test(v)) return { date, startAt: null };
  const t = v.match(/^\d{8}T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!t) return { date, startAt: null };
  if (t[4]) {
    const instant = new Date(Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2], +(t[3] ?? 0)));
    return { date: localDate(instant, timeZone), startAt: instant.toISOString() };
  }
  // Floating or TZID time: the wall-clock date is the session's date.
  return { date, startAt: `${date}T${t[1]}:${t[2]}:${t[3] ?? "00"}` };
}

/** "10 mi", "16km", "5.5 km", "21.1k" → km. */
export function parseDistanceKm(text: string): number | null {
  // Prefer km / miles; plain metres only when nothing else is written (e.g. "6 x 400m" isn't the run's length).
  const m = text.match(/(\d+(?:\.\d+)?)\s*(km|k|mi|miles?)\b/i) ?? text.match(/(\d{4,5})\s*(m)\b/i);
  if (!m) return null;
  const n = Number(m[1]);
  const u = m[2].toLowerCase();
  if (!Number.isFinite(n) || n <= 0) return null;
  const km = u.startsWith("mi") ? n * 1.609344 : u === "m" ? n / 1000 : n;
  return km > 0.2 && km < 400 ? Math.round(km * 100) / 100 : null;
}

/** "45 min", "1h 30m", "1:15:00", "90 minutes" → minutes. */
export function parseDurationMin(text: string): number | null {
  const hm = text.match(/(\d+)\s*h(?:ours?|rs?)?\s*(\d+)\s*m/i);
  if (hm) return +hm[1] * 60 + +hm[2];
  const hours = text.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/i);
  const clock = text.match(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/);
  const mins = text.match(/(\d+)\s*(?:minutes?|mins?|min|m)\b(?!i)/i);
  if (mins) return +mins[1];
  if (hours) return Math.round(+hours[1] * 60);
  if (clock && clock[3]) return +clock[1] * 60 + +clock[2];
  return null;
}

function durationFromEnd(start: string | undefined, end: string | undefined): number | null {
  if (!start || !end) return null;
  const p = (s: string) => {
    const m = s.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?/);
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)) : null;
  };
  const a = p(start);
  const b = p(end);
  if (a === null || b === null || b <= a) return null;
  const min = Math.round((b - a) / 60000);
  return min > 0 && min < 24 * 60 ? min : null;
}

/** Read a feed into sessions within [fromDate, toDate] (local dates, inclusive). */
export function parseTrainingCalendar(ics: string, opts: { timeZone: string; fromDate: string; toDate: string; maxEvents?: number }): CalendarSession[] {
  const lines = unfold(ics);
  if (!lines.some((l) => l.startsWith("BEGIN:VCALENDAR"))) throw new Error("not_ical");
  const out: CalendarSession[] = [];
  let ev: Record<string, { params: string; value: string }> | null = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      ev = {};
      continue;
    }
    if (line === "END:VEVENT") {
      if (ev) {
        const s = ev.DTSTART ? parseStart(ev.DTSTART.params, ev.DTSTART.value, opts.timeZone) : null;
        const status = ev.STATUS?.value.toUpperCase();
        if (s && s.date >= opts.fromDate && s.date <= opts.toDate && status !== "CANCELLED") {
          const title = unescapeText(ev.SUMMARY?.value ?? "").slice(0, 120) || "Workout";
          const desc = unescapeText(ev.DESCRIPTION?.value ?? "").slice(0, 2000);
          const text = `${title}\n${desc}`;
          const c = classifySession(text);
          const distanceKm = c.kind === "run" ? parseDistanceKm(title) ?? parseDistanceKm(desc) : null;
          const durationMin = parseDurationMin(title) ?? parseDurationMin(desc) ?? durationFromEnd(ev.DTSTART?.value, ev.DTEND?.value);
          out.push({
            uid: (ev.UID?.value ?? `${s.date}-${title}`).slice(0, 200),
            date: s.date,
            startAt: s.startAt,
            title,
            kind: c.kind,
            distanceKm,
            durationMin: durationMin && durationMin > 0 && durationMin < 600 ? durationMin : null,
            isLong: c.kind === "run" && isLongRun({ titledLong: c.titledLong, distanceKm, durationMin }),
          });
          if (out.length >= (opts.maxEvents ?? 500)) break;
        }
      }
      ev = null;
      continue;
    }
    if (!ev) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const head = line.slice(0, colon);
    const [name, ...params] = head.split(";");
    ev[name.toUpperCase()] = { params: params.join(";"), value: line.slice(colon + 1) };
  }
  return out;
}
