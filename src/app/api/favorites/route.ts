import { z } from "zod";
import { check, handler, ok, parseJson, requireUser } from "@/lib/api";
import { getEntry, toIngredientRows } from "@/lib/meals";
import { deriveEntrySource } from "@/lib/nutrition/calc";
import { ingredientInput, mealType } from "@/lib/validation";

export const GET = handler(async () => {
  const { supabase } = await requireUser();
  const favorites = check(
    await supabase.from("favorite_foods").select("*").order("is_quick_log", { ascending: false }).order("last_used_at", { ascending: false, nullsFirst: false }).limit(200),
  );
  return ok({ favorites });
});

const schema = z.union([
  z.object({ from_entry_id: z.string().uuid(), name: z.string().trim().min(1).max(200).optional() }),
  z.object({
    name: z.string().trim().min(1).max(200),
    description: z.string().max(500).nullable().optional(),
    kind: z.enum(["food", "meal", "product", "beverage", "recipe"]).default("meal"),
    meal_type: mealType.nullable().optional(),
    ingredients: z.array(ingredientInput).min(1).max(40),
    is_quick_log: z.boolean().optional(),
  }),
]);

/** Save a favorite as an independent snapshot (later edits to the meal don't change it). */
export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, schema);
  let row: Record<string, unknown>;
  if ("from_entry_id" in body) {
    const e = await getEntry(supabase, body.from_entry_id);
    // Bake the serving multiplier into the snapshot so it logs exactly what was eaten.
    const ings = toIngredientRows(e.ingredients).map((i) => {
      const m = e.serving_multiplier;
      if (m === 1) return i;
      const s = (v: number | null) => (v === null ? null : v * m);
      return { ...i, quantity: i.quantity * m, grams: s(i.grams), calories: s(i.calories), protein_g: s(i.protein_g), carbs_g: s(i.carbs_g), fat_g: s(i.fat_g), fiber_g: s(i.fiber_g), sugar_g: s(i.sugar_g), sat_fat_g: s(i.sat_fat_g), sodium_mg: s(i.sodium_mg), cholesterol_mg: s(i.cholesterol_mg) };
    });
    row = { user_id: profile.id, name: body.name ?? e.name, description: e.description, kind: e.ingredients.length > 1 ? "meal" : "food", meal_type: e.meal_type, source: e.source, ingredients: ings };
  } else {
    row = { user_id: profile.id, ...body, source: deriveEntrySource(body.ingredients), ingredients: toIngredientRows(body.ingredients) };
  }
  const favorite = check(await supabase.from("favorite_foods").insert(row).select("*").single());
  return ok({ favorite });
});
