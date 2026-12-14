import { z } from "zod";
import { handler, ok, parseQuery } from "@/lib/api";
import { opsIntegrations } from "@/lib/env";
import { audit } from "@/lib/ops/audit";
import { requireOwner, requireStaff } from "@/lib/ops/auth";
import { getMrrMovements, getRevenueSummary } from "@/lib/ops/billing/metrics";
import { csvResponse, wantsCsv } from "@/lib/ops/http";
import { opsRangeSchema, resolveOpsRange } from "@/lib/ops/range";

const query = opsRangeSchema.extend({
  months: z.coerce.number().int().min(1).max(36).default(12),
  format: z.string().optional(),
});

/** Revenue dashboard data (staff-readable). ?format=csv: monthly MRR movements (owners, audited). */
export const GET = handler(async (req: Request) => {
  const csv = wantsCsv(req);
  const ctx = csv ? await requireOwner() : await requireStaff();
  const q = parseQuery(req.url, query);
  const range = resolveOpsRange(q);
  const [summary, movements] = await Promise.all([getRevenueSummary(range), getMrrMovements(q.months)]);

  if (csv) {
    await audit(ctx, { action: "export.revenue", targetType: "export", after: { months: movements.length, range: range.label } }, req);
    return csvResponse(
      "revenue-mrr-movements",
      ["month", "starting_mrr", "new_mrr", "reactivated_mrr", "expansion_mrr", "contraction_mrr", "churned_mrr", "ending_mrr", "starting_subscribers", "new_subscribers", "reactivated_subscribers", "churned_subscribers", "ending_subscribers"],
      movements.map((m) => [m.month, m.startingMrr, m.newMrr, m.reactivatedMrr, m.expansionMrr, m.contractionMrr, m.churnedMrr, m.endingMrr, m.startingSubscribers, m.newSubscribers, m.reactivatedSubscribers, m.churnedSubscribers, m.endingSubscribers]),
    );
  }

  return ok({
    configured: { revenuecat: opsIntegrations.revenuecat, revenuecatApi: opsIntegrations.revenuecatApi },
    range: { start: range.start, end: range.end, label: range.label, prevStart: range.prevStart, prevEnd: range.prevEnd },
    ...summary,
    movements,
  });
});
