import { z } from "zod";
import { handler, HttpError, ok, parseJson, requireUser } from "@/lib/api";
import { stravaEnv } from "@/lib/env";
import { createAuthorizeUrl } from "@/lib/health/strava";

/** Start "Connect with Strava": returns the Strava authorization URL (single-use state). */
export const POST = handler(async (req: Request) => {
  const { profile } = await requireUser();
  if (!stravaEnv.configured) throw new HttpError(503, "strava_unavailable", "Strava isn't available in Point & Eat yet.");
  const body = await parseJson(req, z.object({ includePrivate: z.boolean().default(false), mobile: z.boolean().default(false) }), 2000);
  return ok({ url: await createAuthorizeUrl(profile.id, body) });
});
