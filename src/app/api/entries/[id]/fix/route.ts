import { z } from "zod";
import { aiErrorResponse } from "@/lib/ai/errors";
import { CORRECTION_SYSTEM } from "@/lib/ai/prompts";
import { runStructured } from "@/lib/ai/run";
import { correctionSchema } from "@/lib/ai/schemas";
import { check, handler, HttpError, ok, parseJson, requireUser, uuid } from "@/lib/api";
import { aiToIngredients, enrichWithReference, foodMemoryContext, getEntry, toIngredientRows } from "@/lib/meals";
import { deriveEntrySource } from "@/lib/nutrition/calc";
import { parsePortionCorrection } from "@/lib/nutrition/corrections";
import type { Ingredient } from "@/lib/nutrition/types";

export const maxDuration = 60;

const schema = z.object({
  text: z.string().trim().min(2).max(800),
  version: z.number().int().positive(),
});

const close = (a: number | null, b: number | null) => (a === null && b === null) || (a !== null && b !== null && Math.abs(a - b) < 0.01);

/**
 * "Fix Results": natural-language correction. Simple whole-meal portion
 * changes are handled deterministically (no AI cost). Otherwise the current
 * structured meal (not the photo) is sent to the AI.
 */
export const POST = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid meal id.");
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, schema);
  const entry = await getEntry(supabase, id);
  if (entry.version !== body.version) throw new HttpError(409, "conflict", "This meal changed elsewhere. Refresh and try again.");

  const snapshot = { name: entry.name, serving_multiplier: entry.serving_multiplier, ingredients: toIngredientRows(entry.ingredients) };

  const quick = parsePortionCorrection(body.text);
  if (quick) {
    check(
      await supabase.rpc("save_food_entry", {
        p_entry: {
          id,
          serving_multiplier: Math.min(50, entry.serving_multiplier * quick.factor),
          previous_snapshot: snapshot,
          ai_meta: { ...entry.ai_meta, change_summary: quick.summary },
        },
        p_ingredients: null,
        p_expected_version: body.version,
      }),
    );
    return ok({ entry: await getEntry(supabase, id), summary: quick.summary, ai: false });
  }

  const meal = {
    meal_name: entry.name,
    description: entry.description ?? "",
    ingredients: entry.ingredients.map((i) => ({
      name: i.name,
      quantity: i.quantity,
      unit: i.unit,
      estimated_grams: i.grams,
      preparation: i.preparation ?? null,
      calories: i.calories,
      protein_g: i.protein_g,
      carbs_g: i.carbs_g,
      fat_g: i.fat_g,
      fiber_g: i.fiber_g,
      sugar_g: i.sugar_g,
      sat_fat_g: i.sat_fat_g,
      sodium_mg: i.sodium_mg,
      cholesterol_mg: i.cholesterol_mg,
    })),
  };
  const memory = await foodMemoryContext(supabase, profile);

  try {
    const { data } = await runStructured({
      feature: "correction",
      userId: profile.id,
      system: CORRECTION_SYSTEM,
      turns: [{ role: "user", content: `MEAL:\n${JSON.stringify(meal)}\n\nCORRECTION:\n${body.text}${memory ? `\n\n${memory}` : ""}` }],
      schema: correctionSchema,
      schemaName: "meal_correction",
    });
    if (!data.ingredients.length) throw new HttpError(422, "empty", "That correction would remove everything. Delete the meal instead.");

    // Preserve unchanged ingredients exactly (including verified sources).
    const aiIngs = aiToIngredients(data);
    const merged: Ingredient[] = aiIngs.map((n) => {
      const same = entry.ingredients.find(
        (o) => o.name.toLowerCase() === n.name.toLowerCase() && Math.abs(o.quantity - n.quantity) < 1e-6 && o.unit === n.unit && close(o.calories, n.calories),
      );
      return same ?? n;
    });
    const enriched = await enrichWithReference(merged);
    const factor = data.servings_multiplier_change && data.servings_multiplier_change > 0 ? data.servings_multiplier_change : 1;

    check(
      await supabase.rpc("save_food_entry", {
        p_entry: {
          id,
          name: data.meal_name || entry.name,
          serving_multiplier: Math.min(50, entry.serving_multiplier * factor),
          source: deriveEntrySource(enriched),
          previous_snapshot: snapshot,
          ai_meta: { ...entry.ai_meta, change_summary: data.change_summary },
        },
        p_ingredients: toIngredientRows(enriched),
        p_expected_version: body.version,
      }),
    );
    return ok({ entry: await getEntry(supabase, id), summary: data.change_summary, ai: true });
  } catch (e) {
    if (e instanceof HttpError) throw e;
    return aiErrorResponse(e);
  }
});
