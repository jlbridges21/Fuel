import { handler, ok } from "@/lib/api";
import { requireStaff } from "@/lib/ops/auth";
import { idParam, type IdRouteContext } from "@/lib/ops/params";
import { createAdminClient } from "@/lib/supabase/server";

/** Subscriptions, revenue transactions and raw RevenueCat events for one user. */
export const GET = handler(async (_req: Request, routeCtx: IdRouteContext) => {
  await requireStaff();
  const id = await idParam(routeCtx, "user id");
  const admin = createAdminClient();
  const [subs, txs, rc] = await Promise.all([
    admin.from("subscriptions").select("*").eq("user_id", id).order("updated_at", { ascending: false }).limit(50),
    admin
      .from("revenue_transactions")
      .select("id, store, product_id, billing_period, period_type, gross_usd, store_fee_usd, net_usd, is_refund, environment, occurred_at")
      .eq("user_id", id)
      .order("occurred_at", { ascending: false })
      .limit(200),
    admin.from("revenuecat_events").select("id, type, environment, event_at, received_at, processed_at, error, matched").eq("user_id", id).order("received_at", { ascending: false }).limit(200),
  ]);
  for (const r of [subs, txs, rc]) if (r.error) throw r.error;
  return ok({ subscriptions: subs.data ?? [], transactions: txs.data ?? [], revenuecatEvents: rc.data ?? [] });
});
