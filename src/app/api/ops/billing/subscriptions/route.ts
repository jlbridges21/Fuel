import { handler, ok, parseQuery } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner, requireStaff } from "@/lib/ops/auth";
import { embeddedEmail, fetchAll, subscriptionFilters, subscriptionsQuery } from "@/lib/ops/billing/queries";
import { csvResponse, wantsCsv } from "@/lib/ops/http";

/** Subscriptions with filters (staff). ?format=csv exports all matches (owners, audited). */
export const GET = handler(async (req: Request) => {
  const csv = wantsCsv(req);
  const ctx = csv ? await requireOwner() : await requireStaff();
  const f = parseQuery(req.url, subscriptionFilters);

  if (csv) {
    const rows = (await fetchAll(() => subscriptionsQuery(f))) as Array<Record<string, unknown>>;
    await audit(ctx, { action: "export.subscriptions", targetType: "export", after: { rows: rows.length, filters: { ...f, format: undefined } } }, req);
    return csvResponse(
      "subscriptions",
      ["user_id", "email", "store", "product_id", "status", "billing_period", "period_type", "price_usd", "price_local", "currency", "environment", "purchased_at", "first_paid_at", "current_period_end", "will_renew", "cancelled_at", "cancel_reason", "billing_issue_at", "expired_at", "refunded_at", "original_transaction_id"],
      rows.map((r) => [r.user_id, embeddedEmail(r), r.store, r.product_id, r.status, r.billing_period, r.period_type, r.price_usd, r.price_local, r.currency, r.environment, r.purchased_at, r.first_paid_at, r.current_period_end, r.will_renew, r.cancelled_at, r.cancel_reason, r.billing_issue_at, r.expired_at, r.refunded_at, r.original_transaction_id]),
    );
  }

  const from = (f.page - 1) * f.limit;
  const { data, count, error } = await subscriptionsQuery(f).range(from, from + f.limit - 1);
  if (error) throw error;
  const rows = ((data ?? []) as Array<Record<string, unknown>>).map(({ profiles: _p, ...r }) => ({ ...r, email: embeddedEmail({ profiles: _p }) }));
  return ok({ rows, total: count ?? 0, page: f.page, limit: f.limit });
});
