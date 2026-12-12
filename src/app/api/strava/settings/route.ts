import { z } from "zod";
import { handler, HttpError, ok, parseJson, requireUser } from "@/lib/api";
import { stravaEnv } from "@/lib/env";
import { createAuthorizeUrl, type StravaCapabilities } from "@/lib/health/strava";
import { createAdminClient } from "@/lib/supabase/server";

/**
 * Athlete-controlled Strava privacy: whether "Only You" (private) activities are imported.
 * Turning it on needs Strava's activity:read_all permission (a quick re-approval);
 * turning it off deletes already-imported private activities right away.
 */
export const PATCH = handler(async (req: Request) => {
  const { profile } = await requireUser();
  const { includePrivate, mobile } = await parseJson(req, z.object({ includePrivate: z.boolean(), mobile: z.boolean().default(false) }), 1000);
  const admin = createAdminClient();
  const { data: integ } = await admin.from("health_integrations").select("id, status, capabilities").eq("user_id", profile.id).eq("provider", "strava").maybeSingle();
  if (!integ || integ.status === "disconnected") throw new HttpError(400, "not_connected", "Strava isn't connected.");
  const caps = (integ.capabilities ?? {}) as StravaCapabilities;
  if (includePrivate && caps.scope !== "all") {
    if (!stravaEnv.configured) throw new HttpError(503, "strava_unavailable", "Strava isn't available in Point & Eat yet.");
    return ok({ reauthorize: await createAuthorizeUrl(profile.id, { includePrivate: true, mobile }) });
  }
  if (!includePrivate) {
    await admin.from("exercise_entries").delete().eq("user_id", profile.id).eq("source", "strava").eq("source_meta->>private", "true");
  }
  await admin.from("health_integrations").update({ capabilities: { ...caps, includePrivate }, updated_at: new Date().toISOString() }).eq("id", integ.id);
  return ok({ includePrivate });
});
