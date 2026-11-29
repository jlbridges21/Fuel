import { z } from "zod";
import { handler, HttpError, ok, parseJson, requireUser } from "@/lib/api";
import { stravaEnv } from "@/lib/env";
import { processStravaEvents, StravaError, syncStrava } from "@/lib/health/strava";
import { createAdminClient } from "@/lib/supabase/server";

export const maxDuration = 60;

/** Manual or automatic (app opened) Strava sync, with freshness limits to respect Strava's rate limits. */
export const POST = handler(async (req: Request) => {
  const { profile } = await requireUser();
  if (!stravaEnv.configured) return ok({ skipped: "unavailable" });
  const { auto, days } = await parseJson(req, z.object({ auto: z.boolean().default(false), days: z.number().int().min(1).max(30).default(3) }));
  const { data: integ } = await createAdminClient().from("health_integrations").select("status, last_attempt_at, last_success_at, external_account_id, capabilities").eq("user_id", profile.id).eq("provider", "strava").maybeSingle();
  if (!integ || integ.status === "disconnected") return ok({ skipped: "not_connected" });
  // Webhook events usually keep Strava current; apply any that are still queued first.
  if (integ.external_account_id) await processStravaEvents({ ownerId: integ.external_account_id, limit: 10 }).catch(() => undefined);
  const since = integ.last_attempt_at ? Date.now() - new Date(integ.last_attempt_at).getTime() : Infinity;
  const limited = (integ.capabilities as { rateLimitedAt?: string | null } | null)?.rateLimitedAt;
  if (limited && Date.now() - new Date(limited).getTime() < 15 * 60_000) {
    if (auto) return ok({ skipped: "rate_limited" });
    throw new HttpError(429, "strava_sync", "Strava is limiting requests. Try again in a few minutes.");
  }
  if (auto && since < 20 * 60_000) return ok({ skipped: "fresh", last_success_at: integ.last_success_at });
  if (!auto && since < 60_000) return ok({ skipped: "too_soon", last_success_at: integ.last_success_at });
  try {
    const r = await syncStrava(profile.id, days);
    return ok({ synced: true, records: r.records, removed: r.removed });
  } catch (e) {
    throw new HttpError(e instanceof StravaError && e.kind === "rate_limited" ? 429 : 502, "strava_sync", e instanceof StravaError ? e.message : "Strava sync failed.");
  }
});
