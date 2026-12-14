import { handler, ok } from "@/lib/api";
import { getUnitEconomics } from "@/lib/ops/metrics";
import { exportCsv, metricsRequest } from "@/lib/ops/metrics/request";

/** AI cost vs revenue. ?format=csv exports the users whose AI cost exceeds their net revenue (Owner). */
export const GET = handler(async (req: Request) => {
  const { ctx, range, csv } = await metricsRequest(req);
  const data = await getUnitEconomics(range, csv ? 500 : 50);
  if (csv) {
    return exportCsv(
      ctx,
      req,
      "unit-economics",
      range,
      ["user_id", "email", "plan", "ai_cost_usd", "net_revenue_usd"],
      data.losers.map((l) => [l.userId, l.email, l.plan, l.costUsd, l.revenueUsd]),
    );
  }
  return ok(data);
});
