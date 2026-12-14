import { z } from "zod";
import { HttpError, handler, ok, parseJson } from "@/lib/api";
import { opsIntegrations } from "@/lib/env";
import { withAudit } from "@/lib/ops/audit";
import { requireOwner } from "@/lib/ops/auth";
import { syncSubscriber } from "@/lib/ops/billing/apply";

const body = z.object({ user_id: z.string().uuid(), reason: z.string().max(500).optional() });

/** Owner: re-pull a user's subscriber record from RevenueCat ("Sync now"). Audited. */
export const POST = handler(async (req: Request) => {
  const ctx = await requireOwner();
  const { user_id, reason } = await parseJson(req, body, 2_000);
  if (!opsIntegrations.revenuecatApi) throw new HttpError(400, "not_configured", "Add REVENUECAT_API_KEY to enable Sync now.");
  const result = await withAudit(ctx, req, { action: "billing.sync", targetType: "user", targetId: user_id, reason: reason ?? null }, async () => {
    const r = await syncSubscriber(user_id);
    return { result: r, before: { plan: r.planBefore }, after: { plan: r.planAfter, subscriptions: r.subscriptions, entitlements: r.activeEntitlements } };
  });
  return ok(result);
});
