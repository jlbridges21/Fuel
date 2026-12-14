import { z } from "zod";
import { handler, ok } from "@/lib/api";
import { getRetention } from "@/lib/ops/metrics";
import { buildCohorts } from "@/lib/ops/metrics/math";
import { exportCsv, metricsRequest } from "@/lib/ops/metrics/request";

/** Weekly cohorts, D1/D7/D30, DAU/WAU/MAU, feature mix. ?basis=app_opened|scan_completed&format=csv */
export const GET = handler(async (req: Request) => {
  const { ctx, q, range, csv } = await metricsRequest(req, {
    basis: z.enum(["app_opened", "scan_completed"]).default("app_opened"),
    weeks: z.coerce.number().int().min(1).max(26).default(12),
  });
  const data = await getRetention(range, q.basis, q.weeks);
  if (csv) {
    const cohorts = buildCohorts(data.cohorts);
    const headers = ["cohort_week", "size", ...Array.from({ length: 13 }, (_, i) => `week_${i}`)];
    return exportCsv(
      ctx,
      req,
      "retention",
      range,
      headers,
      cohorts.map((c) => [c.week, c.size, ...c.cells.map((x) => (x ? x.rate : null))]),
    );
  }
  return ok(data);
});
