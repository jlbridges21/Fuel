import "server-only";
import { z } from "zod";

export const rangeSchema = z.object({
  range: z.enum(["today", "7", "30", "month", "prev_month", "all", "custom"]).default("month"),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** Resolve an admin date filter to a UTC [start, end) interval. */
export function resolveRange(q: z.infer<typeof rangeSchema>, now = new Date()): { start: string | null; end: string | null } {
  const day = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const today = day(now);
  switch (q.range) {
    case "today":
      return { start: today.toISOString(), end: null };
    case "7":
      return { start: new Date(today.getTime() - 6 * 86_400_000).toISOString(), end: null };
    case "30":
      return { start: new Date(today.getTime() - 29 * 86_400_000).toISOString(), end: null };
    case "month":
      return { start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString(), end: null };
    case "prev_month":
      return {
        start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString(),
        end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString(),
      };
    case "custom":
      return {
        start: q.from ? new Date(q.from + "T00:00:00Z").toISOString() : null,
        end: q.to ? new Date(new Date(q.to + "T00:00:00Z").getTime() + 86_400_000).toISOString() : null,
      };
    default:
      return { start: null, end: null };
  }
}

export interface UsageRow {
  id: string;
  user_id: string | null;
  feature: string;
  provider: string;
  model: string;
  status: string;
  input_tokens: number | null;
  output_tokens: number | null;
  cached_input_tokens: number | null;
  audio_seconds: number | null;
  estimated_cost_usd: number;
  duration_ms: number | null;
  error_category: string | null;
  created_at: string;
}

/** Aggregate usage rows by a key. Pure, unit-tested. */
export function aggregate(rows: UsageRow[], key: (r: UsageRow) => string) {
  const total = rows.reduce((s, r) => s + Number(r.estimated_cost_usd), 0);
  const map = new Map<string, { key: string; requests: number; success: number; cost: number; durationSum: number; durationN: number; input: number; output: number }>();
  for (const r of rows) {
    if (r.status === "blocked" || r.status === "pending") continue;
    const k = key(r);
    const m = map.get(k) ?? { key: k, requests: 0, success: 0, cost: 0, durationSum: 0, durationN: 0, input: 0, output: 0 };
    m.requests++;
    if (r.status === "success") m.success++;
    m.cost += Number(r.estimated_cost_usd);
    if (r.duration_ms) {
      m.durationSum += r.duration_ms;
      m.durationN++;
    }
    m.input += (r.input_tokens ?? 0) + (r.cached_input_tokens ?? 0);
    m.output += r.output_tokens ?? 0;
    map.set(k, m);
  }
  return [...map.values()]
    .map((m) => ({
      key: m.key,
      requests: m.requests,
      success: m.success,
      cost: m.cost,
      avgCost: m.requests ? m.cost / m.requests : 0,
      share: total > 0 ? m.cost / total : 0,
      avgDurationMs: m.durationN ? m.durationSum / m.durationN : null,
      inputTokens: m.input,
      outputTokens: m.output,
    }))
    .sort((a, b) => b.cost - a.cost);
}
