import { handler, ok, parseQuery } from "@/lib/api";
import { requireStaff } from "@/lib/ops/auth";
import { embeddedEmail, eventFilters, eventsQuery } from "@/lib/ops/billing/queries";

/** RevenueCat webhook log (summary columns; raw payloads stay in the database). */
export const GET = handler(async (req: Request) => {
  await requireStaff();
  const f = parseQuery(req.url, eventFilters);
  const from = (f.page - 1) * f.limit;
  const { data, count, error } = await eventsQuery(f).range(from, from + f.limit - 1);
  if (error) throw error;
  const rows = ((data ?? []) as Array<Record<string, unknown>>).map(({ profiles: _p, ...r }) => ({ ...r, email: embeddedEmail({ profiles: _p }) }));
  return ok({ rows, total: count ?? 0, page: f.page, limit: f.limit });
});
