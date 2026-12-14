import { handler, ok } from "@/lib/api";
import { requireStaff } from "@/lib/ops/auth";
import { idParam, type IdRouteContext } from "@/lib/ops/params";
import { createAdminClient } from "@/lib/supabase/server";

/** AI usage for one user: request counts and estimated cost by feature (SQL aggregate). */
export const GET = handler(async (_req: Request, routeCtx: IdRouteContext) => {
  await requireStaff();
  const id = await idParam(routeCtx, "user id");
  const { data, error } = await createAdminClient().rpc("ops_user_ai_usage", { p_user: id });
  if (error) throw error;
  const features = ((data ?? []) as Array<{ feature: string; requests: number; successes: number; errors: number; cost_usd: number; last_at: string | null }>).map((r) => ({
    ...r,
    requests: Number(r.requests),
    successes: Number(r.successes),
    errors: Number(r.errors),
    cost_usd: Number(r.cost_usd),
  }));
  const totals = features.reduce((a, r) => ({ requests: a.requests + r.requests, cost_usd: a.cost_usd + r.cost_usd }), { requests: 0, cost_usd: 0 });
  return ok({ features, totals });
});
