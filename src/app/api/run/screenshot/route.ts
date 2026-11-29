import { z } from "zod";
import { aiErrorResponse } from "@/lib/ai/errors";
import { RUN_SCREENSHOT_SYSTEM } from "@/lib/ai/prompts";
import { loadSettings, runStructured } from "@/lib/ai/run";
import { workoutScreenshotSchema } from "@/lib/ai/schemas";
import { handler, HttpError, ok, parseJson, requireUser } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import { normalizeScreenshot } from "@/lib/run/screenshot";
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
  const { profile } = await requireUser();
  const body = await parseJson(req, schema, 6_500_000);
  const settings = await loadSettings();
  if (body.images.length > settings.limits.maxScreenshots) throw new HttpError(400, "too_many", `Up to ${settings.limits.maxScreenshots} screenshots per workout.`);
  await checkRunAiQuota(profile.id, settings.limits.runAiPerDay);
  try {
    const { data } = await runStructured({
      feature: "run_screenshot",
      userId: profile.id,
      system: RUN_SCREENSHOT_SYSTEM,
      turns: [{ role: "user", content: `${body.images.length} screenshot(s) of one workout. Extract the visible summary values.` }],
      images: body.images,
      highDetail: true,
      schema: workoutScreenshotSchema,
      schemaName: "workout_screenshot",
    });
    return ok({ extracted: normalizeScreenshot(data, todayIn(profile.timezone)) });
  } catch (e) {
    return aiErrorResponse(e);
  }
});
