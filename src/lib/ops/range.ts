import "server-only";
import { z } from "zod";
import { rangeSchema, resolveRange } from "../admin";

/**
 * Admin date ranges: the same presets as the in-app admin plus a matching
 * previous period for "compare to previous period" deltas.
 * Query: ?range=today|7|30|month|prev_month|all|custom&from=YYYY-MM-DD&to=YYYY-MM-DD
 */
export const opsRangeSchema = rangeSchema.extend({
  segment: z.string().uuid().optional(),
});
export type OpsRangeQuery = z.infer<typeof opsRangeSchema>;

export interface ResolvedRange {
  /** Inclusive start (ISO). For "all", the epoch. */
  start: string;
  /** Exclusive end (ISO). Defaults to now. */
  end: string;
  /** Same-length period immediately before (null for "all"). */
  prevStart: string | null;
  prevEnd: string | null;
  days: number;
  label: string;
}

const LABEL: Record<string, string> = {
  today: "Today",
  "7": "Last 7 days",
  "30": "Last 30 days",
  month: "This month",
  prev_month: "Last month",
  all: "All time",
  custom: "Custom range",
};

export function resolveOpsRange(q: Pick<OpsRangeQuery, "range" | "from" | "to">, now = new Date()): ResolvedRange {
  const r = resolveRange({ range: q.range, from: q.from, to: q.to }, now);
  const start = r.start ?? new Date(0).toISOString();
  const end = r.end ?? now.toISOString();
  const len = new Date(end).getTime() - new Date(start).getTime();
  const hasPrev = q.range !== "all" && r.start !== null;
  let prevStart: string | null = null;
  let prevEnd: string | null = null;
  if (hasPrev) {
    if (q.range === "month" || q.range === "prev_month") {
      // Calendar month vs the month before it (same number of elapsed days for "month").
      const s = new Date(start);
      const ps = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() - 1, 1));
      prevStart = ps.toISOString();
      prevEnd = q.range === "prev_month" ? start : new Date(ps.getTime() + len).toISOString();
    } else {
      prevStart = new Date(new Date(start).getTime() - len).toISOString();
      prevEnd = start;
    }
  }
  return { start, end, prevStart, prevEnd, days: Math.max(1, Math.ceil(len / 86_400_000)), label: LABEL[q.range] ?? "Range" };
}
