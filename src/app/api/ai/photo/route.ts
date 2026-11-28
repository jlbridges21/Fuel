import { z } from "zod";
import { aiErrorResponse } from "@/lib/ai/errors";
import { analyzeAndLog, existingByRequest, loadUserImages } from "@/lib/ai/meal-flow";
import { loadSettings } from "@/lib/ai/run";
import { handler, HttpError, ok, parseJson, requireUser } from "@/lib/api";
import { aiLogContext } from "@/lib/validation";

export const maxDuration = 60;

const schema = aiLogContext.extend({
  paths: z.array(z.string().min(5).max(200)).min(1).max(4),
  description: z.string().max(1500).optional(),
});

/**
 * Photo food logging. Images are uploaded (compressed) directly to private
 * storage by the client; only their paths are sent here.
 */
export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, schema);
  const settings = await loadSettings();
  if (body.paths.length > settings.limits.maxPhotos) throw new HttpError(400, "too_many", `Up to ${settings.limits.maxPhotos} photos per meal.`);

  const dup = await existingByRequest(supabase, body.client_request_id);
  if (dup) return ok({ status: "logged", entry: dup, duplicate: true });

  const sizes: Record<string, number> = {};
  const images = await loadUserImages(supabase, profile.id, "meal-photos", body.paths, sizes);
  try {
    const result = await analyzeAndLog({
      supabase,
      profile,
      ctx: body,
      method: "photo",
      feature: "photo",
      description: body.description,
      images,
      photoPaths: body.paths.slice(0, 1),
      photoSizes: sizes,
    });
    // Extra angle photos aren't kept; no-food photos are removed right away.
    const toRemove = result.status === "logged" ? body.paths.slice(1) : body.paths;
    if (toRemove.length) await supabase.storage.from("meal-photos").remove(toRemove);
    return ok(result);
  } catch (e) {
    await supabase.storage.from("meal-photos").remove(body.paths).catch(() => undefined);
    return aiErrorResponse(e);
  }
});
