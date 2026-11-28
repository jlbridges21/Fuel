import { z } from "zod";
import { check, handler, HttpError, ok, parseJson, requireUser, uuid } from "@/lib/api";
import { toIngredientRows } from "@/lib/meals";
import { deriveEntrySource } from "@/lib/nutrition/calc";
import { ingredientInput, mealType } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };
async function idOf(ctx: Ctx) {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid id.");
  return id;
}

const schema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(500).nullable().optional(),
  meal_type: mealType.nullable().optional(),
  is_quick_log: z.boolean().optional(),
  ingredients: z.array(ingredientInput).min(1).max(40).optional(),
});

export const PATCH = handler(async (req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { supabase } = await requireUser();
  const body = await parseJson(req, schema);
  const update: Record<string, unknown> = { ...body };
  if (body.ingredients) {
    update.ingredients = toIngredientRows(body.ingredients);
    update.source = deriveEntrySource(body.ingredients);
  }
  const favorite = check(await supabase.from("favorite_foods").update(update).eq("id", id).select("*").maybeSingle());
  if (!favorite) throw new HttpError(404, "not_found", "Favorite not found.");
  return ok({ favorite });
});

export const DELETE = handler(async (_req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { supabase } = await requireUser();
  check(await supabase.from("favorite_foods").delete().eq("id", id));
  return ok({ deleted: true });
});
