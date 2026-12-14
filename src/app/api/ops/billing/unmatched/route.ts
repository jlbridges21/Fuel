import { handler, ok, parseQuery } from "@/lib/api";
import { requireStaff } from "@/lib/ops/auth";
import { embeddedEmail, eventFilters, eventsQuery } from "@/lib/ops/billing/queries";

/**
 * RevenueCat events whose app_user_id isn't one of our users (the app didn't
 * call Purchases.logIn(userId) before purchasing). Owners can attach them.
 */
export const GET = handler(async (req: Request) => {
  await requireStaff();
  const f = parseQuery(req.url, eventFilters);
  const from = (f.page - 1) * f.limit;
  const { data, count, error } = await eventsQuery({ ...f, matched: "false" }).range(from, from + f.limit - 1);
  if (error) throw error;
  const rows = ((data ?? []) as Array<Record<string, unknown>>).map(({ profiles: _p, ...r }) => ({ ...r, email: embeddedEmail({ profiles: _p }) }));
  return ok({ rows, total: count ?? 0, page: f.page, limit: f.limit });
});
