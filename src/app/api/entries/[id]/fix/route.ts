import { z } from "zod";
import { aiErrorResponse } from "@/lib/ai/errors";
import { loadUserImages } from "@/lib/ai/meal-flow";
import { CORRECTION_SYSTEM } from "@/lib/ai/prompts";
import { runStructured } from "@/lib/ai/run";
import { correctionSchema } from "@/lib/ai/schemas";
import { check, handler, HttpError, ok, parseJson, requireUser, uuid } from "@/lib/api";
import { aiToIngredients, enrichWithReference, foodMemoryContext, getEntry, saveSuggestedPreferences, toIngredientRows } from "@/lib/meals";
import { deriveEntrySource, entryTotals, fmt, fromPer100g } from "@/lib/nutrition/calc";
import { parseCalorieTarget, parsePortionCorrection, scaleIngredients } from "@/lib/nutrition/corrections";
import { offBarcode } from "@/lib/nutrition/off";
import type { AiMeta, Ingredient } from "@/lib/nutrition/types";

export const maxDuration = 60;

const per100 = z.object({
  calories: z.number().nullable().optional(),
  protein_g: z.number().nullable().optional(),
  carbs_g: z.number().nullable().optional(),
  fat_g: z.number().nullable().optional(),
  fiber_g: z.number().nullable().optional(),
  sugar_g: z.number().nullable().optional(),
  sat_fat_g: z.number().nullable().optional(),
  sodium_mg: z.number().nullable().optional(),
  cholesterol_mg: z.number().nullable().optional(),
});

const schema = z.object({
  text: z.string().trim().max(800).default(""),
  version: z.number().int().positive(),
  /** Photos (label, package, the food) uploaded to the user's meal-photos folder, used as evidence only. */
  photo_paths: z.array(z.string().min(5).max(200)).max(2).default([]),
  /** A product scanned by barcode: authoritative nutrition for one ingredient. */
  product: z
    .object({
      id: z.string().max(40),
      name: z.string().min(1).max(200),
      brand: z.string().max(120).nullable(),
      per100g: per100,
      serving: z.object({ quantity: z.number(), unit: z.string().max(40), grams: z.number().nullable(), text: z.string().max(120).nullable() }).nullable(),
    })
    .nullable()
    .default(null),
  /** Remove the learned personal adjustment that was applied when this meal was logged. */
  undo_adjustment: z.boolean().default(false),
});

const AI_METHODS: string[] = ["photo", "label", "text", "voice"];

const close = (a: number | null, b: number | null) => (a === null && b === null) || (a !== null && b !== null && Math.abs(a - b) < 0.01);
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Appends shown calories, before → after, so the user can see what moved. */
function withDelta(summary: string, before: number | null, after: number | null) {
  if (before === null || after === null || Math.round(before) === Math.round(after)) return summary;
  return `${summary.replace(/\.?\s*$/, ".")} (${fmt("calories", before)} → ${fmt("calories", after)} cal)`;
}

/**
 * "Fix Results": natural-language correction, optionally with photos or a
 * scanned product. Whole-meal portion changes and "this was 700 calories"
 * are handled deterministically (no AI cost). Otherwise the current
 * structured meal (plus any attached evidence) is sent to the AI.
 */
export const POST = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid meal id.");
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, schema);
  if (body.text.length < 2 && !body.photo_paths.length && !body.product && !body.undo_adjustment) throw new HttpError(400, "empty", "Tell us what to fix, or attach a photo or barcode.");
  const entry = await getEntry(supabase, id);
  if (entry.version !== body.version) throw new HttpError(409, "conflict", "This meal changed elsewhere. Refresh and try again.");

  const snapshot = { name: entry.name, serving_multiplier: entry.serving_multiplier, ingredients: toIngredientRows(entry.ingredients), ai_meta: entry.ai_meta };
  const cleanupPhotos = () => (body.photo_paths.length ? supabase.storage.from("meal-photos").remove(body.photo_paths).then(() => undefined, () => undefined) : Promise.resolve());

  const save = async (patch: { serving_multiplier?: number; [k: string]: unknown }, ingredients: Ingredient[] | null, summary: string, ai: boolean, meta: Partial<AiMeta> = {}) => {
    const after = entryTotals({ ingredients: ingredients ?? entry.ingredients, serving_multiplier: patch.serving_multiplier ?? entry.serving_multiplier }).calories;
    const full = withDelta(summary, entryTotals(entry).calories, after);
    check(
      await supabase.rpc("save_food_entry", {
        p_entry: { id, previous_snapshot: snapshot, ...patch, ai_meta: { ...entry.ai_meta, ...meta, change_summary: full } },
        p_ingredients: ingredients ? toIngredientRows(ingredients) : null,
        p_expected_version: body.version,
      }),
    );
    return ok({ entry: await getEntry(supabase, id), summary: full, ai, changed: true });
  };

  /** Scale every ingredient so the meal (as eaten, incl. portion) totals `target` calories. */
  const scaleTo = async (target: number, ai: boolean) => {
    const current = entryTotals(entry).calories;
    if (current === null || current <= 0) throw new HttpError(422, "unknown_calories", "This meal has no calorie total to adjust. Edit an ingredient instead.");
    const factor = target / current;
    const summary = `Adjusted the meal to ${fmt("calories", target)} calories, keeping the same macro balance.`;
    // The user stated the number, so it's as certain as it gets.
    return save({ source: deriveEntrySource(entry.ingredients) }, scaleIngredients(entry.ingredients, factor), summary, ai, { confidence_score: 10, confidence_reason: null });
  };

  if (body.undo_adjustment) {
    const adj = entry.ai_meta.personal_adjustment;
    if (!adj?.factor) throw new HttpError(400, "nothing_to_undo", "This meal wasn't adjusted.");
    return save({ source: deriveEntrySource(entry.ingredients) }, scaleIngredients(entry.ingredients, 1 / adj.factor), "Removed the adjustment from your past corrections.", false, {
      personal_adjustment: null,
      confidence_score: Math.max(1, (entry.ai_meta.confidence_score ?? 6) - 1),
    });
  }

  if (!body.photo_paths.length && !body.product) {
    const quick = parsePortionCorrection(body.text);
    if (quick) return save({ serving_multiplier: Math.min(50, entry.serving_multiplier * quick.factor) }, null, quick.summary, false);
    const target = parseCalorieTarget(body.text);
    if (target !== null) return scaleTo(target, false);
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
  const product = body.product;
  const productBlock = product
    ? `\n\nPRODUCT (verified, per 100 g):\n${JSON.stringify({ name: product.name, brand: product.brand, per100g: product.per100g, serving: product.serving?.text ?? null, serving_grams: product.serving?.grams ?? null })}`
    : "";
  const correction = body.text || (product ? "Use this product in the meal." : "Use the attached photo to correct the meal.");

  try {
    const images = body.photo_paths.length ? await loadUserImages(supabase, profile.id, "meal-photos", body.photo_paths) : undefined;
    const { data } = await runStructured({
      feature: "correction",
      // Fixing a meal the AI logged stays free after the last free scan. Turning a meal typed by hand into an AI estimate is a scan.
      ...(AI_METHODS.includes(entry.method) ? {} : { needsScans: true }),
      userId: profile.id,
      system: CORRECTION_SYSTEM,
      turns: [{ role: "user", content: `MEAL:\n${JSON.stringify(meal)}\n\nCORRECTION:\n${correction}${productBlock}${memory ? `\n\n${memory}` : ""}` }],
      images,
      highDetail: Boolean(images?.length),
      schema: correctionSchema,
      schemaName: "meal_correction",
    });
    await cleanupPhotos();
    if (data.suggested_preferences.length) await saveSuggestedPreferences(supabase, profile.id, data.suggested_preferences).catch(() => undefined);

    if (data.target_total_calories && data.target_total_calories > 0 && !product) return scaleTo(data.target_total_calories, true);
    if (!data.ingredients.length) throw new HttpError(422, "empty", "That correction would remove everything. Delete the meal instead.");

    // Preserve unchanged ingredients exactly (including verified sources).
    const aiIngs = aiToIngredients(data);
    let merged: Ingredient[] = aiIngs.map((n) => {
      const same = entry.ingredients.find((o) => sameName(o.name, n.name) && Math.abs(o.quantity - n.quantity) < 1e-6 && o.unit === n.unit && close(o.calories, n.calories));
      return same ?? n;
    });
    // Only look up reference values for genuinely new items. An item the AI edited
    // keeps the AI's numbers — re-deriving it from grams would undo the fix.
    merged = merged.map((n) => {
      const prev = entry.ingredients.find((o) => sameName(o.name, n.name));
      if (!prev) return n;
      const { _usda, ...rest } = n as Ingredient & { _usda?: string };
      void _usda;
      // Numbers adjusted from an Open Food Facts product still need its credit.
      return { ...rest, external_id: rest.external_id ?? offBarcode(prev) };
    });
    let enriched = await enrichWithReference(merged);

    // The scanned product's nutrients come from the product database, not the AI.
    const pIdx = data.attached_product_index;
    if (product && pIdx !== null && Number.isInteger(pIdx) && pIdx >= 0 && pIdx < enriched.length) {
      const ing = enriched[pIdx];
      const grams = ing.grams && ing.grams > 0 ? ing.grams : (product.serving?.grams ?? 100);
      enriched = enriched.map((x, i) =>
        i === pIdx
          ? {
              ...x,
              name: product.brand ? `${product.name} (${product.brand})` : product.name,
              grams,
              ...fromPer100g(product.per100g, grams),
              source: "product_db",
              external_id: product.id,
              ref_per_100g: product.per100g,
              confidence: "high",
              is_assumed: false,
              note: product.serving?.text ? `Serving: ${product.serving.text}` : null,
            }
          : x,
      );
    }

    const factor = data.servings_multiplier_change && data.servings_multiplier_change > 0 ? data.servings_multiplier_change : 1;
    const unchanged =
      factor === 1 &&
      enriched.length === entry.ingredients.length &&
      enriched.every((n, i) => {
        const o = entry.ingredients[i];
        return sameName(o.name, n.name) && Math.abs(o.quantity - n.quantity) < 1e-6 && close(o.calories, n.calories) && close(o.protein_g, n.protein_g) && close(o.carbs_g, n.carbs_g) && close(o.fat_g, n.fat_g);
      }) &&
      (!data.meal_name || data.meal_name === entry.name);
    if (unchanged) {
      return ok({ entry, summary: "Nothing needed changing. Try naming the item or the total calories you expect.", ai: true, changed: false });
    }

    return save(
      { name: data.meal_name || entry.name, serving_multiplier: Math.min(50, entry.serving_multiplier * factor), source: deriveEntrySource(enriched) },
      enriched,
      data.change_summary,
      true,
      { confidence_score: Math.min(10, Math.max(1, Math.round(data.confidence_score))), confidence_reason: data.confidence_reason, confirmed: false },
    );
  } catch (e) {
    await cleanupPhotos();
    if (e instanceof HttpError) throw e;
    return aiErrorResponse(e);
  }
});
