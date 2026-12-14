import { z } from "zod";
import { handler, ok, parseQuery } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner, requireStaff } from "@/lib/ops/auth";
import { embeddedEmail, fetchAll, transactionFilters, transactionsQuery } from "@/lib/ops/billing/queries";
import { csvResponse, wantsCsv } from "@/lib/ops/http";
import { opsRangeSchema, resolveOpsRange } from "@/lib/ops/range";

const query = transactionFilters.extend({
  range: opsRangeSchema.shape.range.unwrap().optional(),
  from: opsRangeSchema.shape.from,
  to: opsRangeSchema.shape.to,
  format: z.string().optional(),
});

/**
 * Revenue transactions (staff). Filters by the global date range
 * (?range=…&from=&to=) when given. ?format=csv exports all matches (owners, audited).
 */
export const GET = handler(async (req: Request) => {
  const csv = wantsCsv(req);
  const ctx = csv ? await requireOwner() : await requireStaff();
  const q = parseQuery(req.url, query);
  const r = q.range ? resolveOpsRange({ range: q.range, from: q.from, to: q.to }) : null;
  const win = r ? { start: r.start, end: r.end } : null;

  if (csv) {
    const rows = (await fetchAll(() => transactionsQuery(q, win))) as Array<Record<string, unknown>>;
    await audit(ctx, { action: "export.transactions", targetType: "export", after: { rows: rows.length, range: q.range ?? "all" } }, req);
    return csvResponse(
      "revenue-transactions",
      ["occurred_at", "user_id", "email", "store", "product_id", "billing_period", "period_type", "gross_usd", "store_fee_usd", "net_usd", "is_refund", "environment", "rc_event_id"],
      rows.map((r) => [r.occurred_at, r.user_id, embeddedEmail(r), r.store, r.product_id, r.billing_period, r.period_type, r.gross_usd, r.store_fee_usd, r.net_usd, r.is_refund, r.environment, r.rc_event_id]),
    );
  }

  const from = (q.page - 1) * q.limit;
  const { data, count, error } = await transactionsQuery(q, win).range(from, from + q.limit - 1);
  if (error) throw error;
  const rows = ((data ?? []) as Array<Record<string, unknown>>).map(({ profiles: _p, ...r }) => ({ ...r, email: embeddedEmail({ profiles: _p }) }));
  return ok({ rows, total: count ?? 0, page: q.page, limit: q.limit });
});
