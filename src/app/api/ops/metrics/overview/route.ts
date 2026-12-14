import { handler, ok } from "@/lib/api";
import { getDailySeries, getKpiSummary, last30Days, type KpiSummary } from "@/lib/ops/metrics";
import { exportCsv, metricsRequest } from "@/lib/ops/metrics/request";

/** Overview KPIs (with previous period) + 30-day sign-ups vs conversions. ?format=csv for Owners. */
export const GET = handler(async (req: Request) => {
  const { ctx, range, csv } = await metricsRequest(req);
  const window = last30Days(range);
  const [kpis, daily] = await Promise.all([getKpiSummary(range), getDailySeries(window.start, window.end)]);
  if (csv) {
    const rows: unknown[][] = [];
    for (const [k, v] of Object.entries(kpis)) {
      if (v && typeof v === "object" && "current" in v) rows.push([k, v.current, v.previous, v.change]);
      else if (typeof v === "number") rows.push([k, v, null, null]);
    }
    for (const s of kpis.topSources) rows.push([`source:${s.source}`, s.signups, null, null]);
    return exportCsv(ctx, req, "overview", range, ["metric", "current", "previous", "change"], rows);
  }
  return ok({ kpis: kpis satisfies KpiSummary, daily });
});
