import { handler, ok } from "@/lib/api";
import { opsIntegrations } from "@/lib/env";
import { requireStaff } from "@/lib/ops/auth";
import { getState } from "@/lib/ops/state";
import { createAdminClient } from "@/lib/supabase/server";

/** RevenueCat integration status for Billing and Settings. */
export const GET = handler(async () => {
  await requireStaff();
  const admin = createAdminClient();
  const [last, unmatched, errors, total, run] = await Promise.all([
    admin.from("revenuecat_events").select("received_at").order("received_at", { ascending: false }).limit(1).maybeSingle(),
    admin.from("revenuecat_events").select("id", { count: "exact", head: true }).eq("matched", false),
    admin.from("revenuecat_events").select("id", { count: "exact", head: true }).not("error", "is", null),
    admin.from("revenuecat_events").select("id", { count: "exact", head: true }),
    getState<Record<string, unknown>>("run:revenuecat_webhook"),
  ]);
  return ok({
    revenuecat: opsIntegrations.revenuecat,
    revenuecatApi: opsIntegrations.revenuecatApi,
    lastWebhookAt: (last.data as { received_at?: string } | null)?.received_at ?? null,
    lastError: (run?.last_error as string | undefined) ?? null,
    lastErrorAt: (run?.last_error_at as string | undefined) ?? null,
    counts: { events: total.count ?? 0, unmatched: unmatched.count ?? 0, errors: errors.count ?? 0 },
  });
});
