import { z } from "zod";
import { check, handler, HttpError, ok, parseJson, requireUser, uuid } from "@/lib/api";
import { getEntry, resolveLogTime, saveNewEntry } from "@/lib/meals";
import type { Ingredient } from "@/lib/nutrition/types";
import { ingredientInput, isoDateStr, mealType, timeStr } from "@/lib/validation";

const schema = z.object({
  client_request_id: z.string().uuid(),
  local_date: isoDateStr,
  time: timeStr.optional(),
  meal_type: mealType.optional(),
  serving_multiplier: z.number().positive().max(50).default(1),
});

/** One-tap logging of a saved favorite. No AI call, no AI cost. */
export const POST = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid id.");
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, schema);
  const fav = check(await supabase.from("favorite_foods").select("*").eq("id", id).maybeSingle());
  if (!fav) throw new HttpError(404, "not_found", "Favorite not found.");
  const ingredients = z.array(ingredientInput).parse(fav.ingredients) as Ingredient[];
  const res = await saveNewEntry(supabase, {
    client_request_id: body.client_request_id,
    name: fav.name,
    description: fav.description,
    time: resolveLogTime(profile, body.local_date, body.time, body.meal_type ?? fav.meal_type ?? undefined),
    method: "favorite",
    serving_multiplier: body.serving_multiplier,
    ingredients,
  });
  if (!res.duplicate) {
    await supabase.from("favorite_foods").update({ use_count: (fav.use_count ?? 0) + 1, last_used_at: new Date().toISOString() }).eq("id", id);
  }
  return ok({ entry: await getEntry(supabase, res.id), duplicate: res.duplicate });
});
