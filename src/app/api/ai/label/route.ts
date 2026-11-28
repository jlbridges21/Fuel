import { z } from "zod";
import { aiErrorResponse } from "@/lib/ai/errors";
import { loadUserImages } from "@/lib/ai/meal-flow";
import { LABEL_SYSTEM } from "@/lib/ai/prompts";
import { runStructured } from "@/lib/ai/run";
import { labelSchema } from "@/lib/ai/schemas";
import { handler, ok, parseJson, requireUser } from "@/lib/api";

export const maxDuration = 60;

/**
 * Extract nutrition facts from a label photo. Nothing is logged here: the
 * user confirms values and servings, then the client saves via /api/entries.
 */
export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const { path } = await parseJson(req, z.object({ path: z.string().min(5).max(200) }));
  const images = await loadUserImages(supabase, profile.id, "meal-photos", [path]);
  try {
    const { data } = await runStructured({
      feature: "label",
      userId: profile.id,
      system: LABEL_SYSTEM,
      turns: [{ role: "user", content: "Extract the nutrition facts from this label." }],
      images,
      highDetail: true,
      schema: labelSchema,
      schemaName: "nutrition_label",
    });
    return ok({ label: data, path });
  } catch (e) {
    await supabase.storage.from("meal-photos").remove([path]).catch(() => undefined);
    return aiErrorResponse(e);
  }
});
