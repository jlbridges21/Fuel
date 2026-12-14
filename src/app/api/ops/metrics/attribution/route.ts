import { handler, ok } from "@/lib/api";
import { getAttribution } from "@/lib/ops/metrics";
import { exportCsv, metricsRequest } from "@/lib/ops/metrics/request";

/** Sign-ups → trials → paid → revenue by first-touch source, campaign, landing page and blog post, with CAC. */
export const GET = handler(async (req: Request) => {
  const { ctx, range, csv } = await metricsRequest(req);
  const data = await getAttribution(range);
  if (csv) {
    const rows: unknown[][] = [
      ...data.bySource.map((s) => ["source", s.source, s.signups, s.trials, s.paid, s.revenueUsd, s.spendUsd, s.cac, s.paybackMonths]),
      ...data.byCampaign.map((c) => ["campaign", `${c.source} / ${c.medium} / ${c.campaign}`, c.signups, c.trials, c.paid, c.revenueUsd, null, null, null]),
      ...data.byLanding.map((c) => ["landing_page", c.key, c.signups, c.trials, c.paid, c.revenueUsd, null, null, null]),
      ...data.byBlog.map((c) => ["blog_post", c.key, c.signups, c.trials, c.paid, c.revenueUsd, null, null, null]),
    ];
    return exportCsv(ctx, req, "attribution", range, ["dimension", "value", "signups", "trials", "paid", "revenue_usd", "spend_usd", "cac_usd", "payback_months"], rows);
  }
  return ok(data);
});
