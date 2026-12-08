import { z } from "zod";
import { aiErrorResponse } from "@/lib/ai/errors";
import { loadSettings } from "@/lib/ai/run";
import { extractWorkoutScreenshot } from "@/lib/activity/screenshot-server";
import { handler, ok, parseJson, requireRunUser } from "@/lib/api";
import { checkRunAiQuota } from "@/lib/run/server";

export const maxDuration = 60;

const schema = z.object({
  images: z.array(z.object({ base64: z.string().min(100).max(1_600_000).regex(/^[A-Za-z0-9+/=]+$/), mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]) })).min(1).max(4),
});

/**
 * Extract visible workout data from screenshots for the user to review.
 * Images are processed in memory and never stored. Nothing is saved until the
 * user confirms the reviewed values (POST /api/run/results).
 */
export const POST = handler(async (req: Request) => {
  const { profile } = await requireRunUser();
  const body = await parseJson(req, schema, 6_500_000);
  const settings = await loadSettings();
  await checkRunAiQuota(profile.id, settings.limits.runAiPerDay);
  try {
    return ok({ extracted: await extractWorkoutScreenshot(profile, body.images) });
  } catch (e) {
    return aiErrorResponse(e);
  }
});
