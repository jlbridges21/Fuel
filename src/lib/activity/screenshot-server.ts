import "server-only";
import { RUN_SCREENSHOT_SYSTEM } from "../ai/prompts";
import { loadSettings, runStructured } from "../ai/run";
import { workoutScreenshotSchema } from "../ai/schemas";
import { HttpError, type Profile } from "../api";
import { todayIn } from "../dates";
import { normalizeScreenshot, type ExtractedWorkout } from "../run/screenshot";
import { createAdminClient } from "../supabase/server";

export interface ScreenshotImage {
  base64: string;
  mediaType: "image/jpeg" | "image/png" | "image/webp";
}

/**
 * Read visible workout values from 1–N screenshots of ONE workout. Images are
 * processed in memory and never stored; nothing is saved until the user
 * confirms the reviewed values. Shared by Fuel's Log workout and Fuel Run.
 */
export async function extractWorkoutScreenshot(profile: Profile, images: ScreenshotImage[]): Promise<ExtractedWorkout> {
  const settings = await loadSettings();
  if (images.length > settings.limits.maxScreenshots) throw new HttpError(400, "too_many", `Up to ${settings.limits.maxScreenshots} screenshots per workout.`);
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count } = await createAdminClient().from("ai_usage_logs").select("id", { count: "exact", head: true }).eq("user_id", profile.id).eq("feature", "run_screenshot").gte("created_at", since);
  if ((count ?? 0) >= settings.limits.runAiPerDay) throw new HttpError(429, "screenshot_daily", "You've reached today's limit for workout screenshots. You can still enter the workout by hand.");
  const { data } = await runStructured({
    feature: "run_screenshot",
    userId: profile.id,
    system: RUN_SCREENSHOT_SYSTEM,
    turns: [{ role: "user", content: `${images.length} screenshot(s) of one workout. Extract the visible summary values.` }],
    images,
    highDetail: true,
    schema: workoutScreenshotSchema,
    schemaName: "workout_screenshot",
  });
  return normalizeScreenshot(data, todayIn(profile.timezone));
}
