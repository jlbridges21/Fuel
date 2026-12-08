import { z } from "zod";
import { aiErrorResponse } from "@/lib/ai/errors";
import { extractWorkoutScreenshot } from "@/lib/activity/screenshot-server";
import { handler, ok, parseJson, requireUser } from "@/lib/api";

export const maxDuration = 60;

const schema = z.object({
  images: z.array(z.object({ base64: z.string().min(100).max(1_600_000).regex(/^[A-Za-z0-9+/=]+$/), mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]) })).min(1).max(4),
});

/** Extract a workout from screenshots (Runna, Garmin, Strava, Apple Fitness…) for review in Log workout. */
export const POST = handler(async (req: Request) => {
  const { profile } = await requireUser();
  const body = await parseJson(req, schema, 6_500_000);
  try {
    return ok({ extracted: await extractWorkoutScreenshot(profile, body.images) });
  } catch (e) {
    return aiErrorResponse(e);
  }
});
