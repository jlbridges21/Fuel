import { z } from "zod";
import { handler, HttpError, ok, parseJson, requireUser } from "@/lib/api";
import { GarminError, syncGarmin } from "@/lib/health/garmin";
import { createAdminClient } from "@/lib/supabase/server";

export const maxDuration = 60;

/** Manual or automatic (dashboard open) Garmin sync with freshness checks. */
export const POST = handler(async (req: Request) => {
  const { profile } = await requireUser();
  const { auto, days } = await parseJson(req, z.object({ auto: z.boolean().default(false), days: z.number().int().min(1).max(30).default(3) }));
  const { data: integ } = await createAdminClient().from("health_integrations").select("status, last_attempt_at, last_success_at").eq("user_id", profile.id).eq("provider", "garmin").maybeSingle();
  if (!integ || integ.status === "disconnected") return ok({ skipped: "not_connected" });
  const since = integ.last_attempt_at ? Date.now() - new Date(integ.last_attempt_at).getTime() : Infinity;
  if (auto && since < 30 * 60_000) return ok({ skipped: "fresh", last_success_at: integ.last_success_at });
  if (!auto && since < 60_000) return ok({ skipped: "too_soon", last_success_at: integ.last_success_at });
  try {
    const r = await syncGarmin(profile.id, days);
    return ok({ synced: true, records: r.records });
  } catch (e) {
    throw new HttpError(e instanceof GarminError && e.kind === "rate_limited" ? 429 : 502, "garmin_sync", e instanceof GarminError ? e.message : "Garmin sync failed.");
  }
});
