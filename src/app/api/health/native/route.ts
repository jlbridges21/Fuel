import { z } from "zod";
import { handler, HttpError, ok, parseJson, parseQuery } from "@/lib/api";
import { isValidTimeZone } from "@/lib/dates";
import { requireUserOrDevice } from "@/lib/device";
import { healthExport, nativeSync, nativeSyncSchema } from "@/lib/health/native";

export const maxDuration = 60;

/** Apple Health → Point & Eat: what changed on the phone since its last sync. */
export const POST = handler(async (req: Request) => {
  const { profile } = await requireUserOrDevice();
  const body = await parseJson(req, nativeSyncSchema, 500_000);
  if (!isValidTimeZone(body.timezone)) throw new HttpError(400, "invalid", "Unknown time zone.");
  return ok(await nativeSync(profile, body));
});

/** Point & Eat → Apple Health: what the app should write or remove. */
export const GET = handler(async (req: Request) => {
  const { profile } = await requireUserOrDevice();
  const { since } = parseQuery(req.url, z.object({ since: z.iso.datetime({ offset: true }) }));
  return ok(await healthExport(profile.id, since));
});
