import { z } from "zod";
import { handler, HttpError, ok, parseJson, requireUser } from "@/lib/api";
import { opsIntegrations } from "@/lib/env";
import { syncSubscriber } from "@/lib/ops/billing/apply";
import { trackPaywallViewed } from "@/lib/events";
import { planStatus } from "@/lib/plans";

export const maxDuration = 30;

const recent = new Map<string, number[]>();
/** A person (or a stuck app) can't make us hammer RevenueCat. Per server instance, which is enough for that. */
function allowed(userId: string): boolean {
  const now = Date.now();
  const times = (recent.get(userId) ?? []).filter((t) => now - t < 60_000);
  if (times.length >= 12) return false;
  if (recent.size > 5000) recent.clear();
  recent.set(userId, [...times, now]);
  return true;
}

/**
 * The app says "something about my subscription may have changed" (bought,
 * restored, managed). It can't say what: we ask RevenueCat, which checked it
 * with Apple, so access never rests on the phone's word or on a late webhook.
 */
export const POST = handler(async () => {
  const { profile } = await requireUser();
  if (!opsIntegrations.revenuecatApi) throw new HttpError(503, "not_configured", "Subscriptions aren't set up on the server yet.");
  if (!allowed(profile.id)) throw new HttpError(429, "rate_limited", "Please wait a minute and try again.");
  await syncSubscriber(profile.id);
  return ok({ plan: await planStatus(profile.id) });
});

/** The plans screen was shown. */
export const PUT = handler(async (req: Request) => {
  const { profile } = await requireUser();
  const { placement } = await parseJson(req, z.object({ placement: z.enum(["trial_ended", "profile", "scan", "low_scans"]) }), 500);
  await trackPaywallViewed(profile.id, placement);
  return ok({ ok: true });
});
