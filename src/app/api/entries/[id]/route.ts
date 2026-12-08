import { check, handler, HttpError, ok, parseJson, requireUser, uuid } from "@/lib/api";
import { getEntry, resolveLogTime, toIngredientRows } from "@/lib/meals";
import { deriveEntrySource } from "@/lib/nutrition/calc";
import { updateEntryInput } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };

async function idFrom(ctx: Ctx) {
  const { id } = await ctx.params;
  const parsed = uuid.safeParse(id);
  if (!parsed.success) throw new HttpError(400, "invalid_id", "Invalid meal id.");
  return parsed.data;
}

export const GET = handler(async (_req: Request, ctx: Ctx) => {
  const { supabase } = await requireUser();
  return ok({ entry: await getEntry(supabase, await idFrom(ctx)) });
});

/** Edit an entry (with optimistic version check) or undo the last AI correction. */
export const PATCH = handler(async (req: Request, ctx: Ctx) => {
  const id = await idFrom(ctx);
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, updateEntryInput);
  const current = await getEntry(supabase, id);

  const entryPatch: Record<string, unknown> = { id };
  let ingredients: ReturnType<typeof toIngredientRows> | null = null;

  if (body.undo) {
    const snap = current.previous_snapshot as { name: string; serving_multiplier: number; ingredients: Parameters<typeof toIngredientRows>[0]; ai_meta?: Record<string, unknown> } | null;
    if (!snap) throw new HttpError(400, "nothing_to_undo", "There's nothing to undo.");
    entryPatch.name = snap.name;
    entryPatch.serving_multiplier = snap.serving_multiplier;
    entryPatch.previous_snapshot = null;
    entryPatch.ai_meta = { ...current.ai_meta, ...(snap.ai_meta ?? {}), change_summary: null };
    entryPatch.source = deriveEntrySource(snap.ingredients);
    ingredients = toIngredientRows(snap.ingredients);
  } else {
    if (body.name !== undefined) entryPatch.name = body.name;
    if (body.meal_type !== undefined) entryPatch.meal_type = body.meal_type;
    if (body.serving_multiplier !== undefined) entryPatch.serving_multiplier = body.serving_multiplier;
    if (body.notes !== undefined) entryPatch.notes = body.notes;
    if (body.confirm_estimate) entryPatch.ai_meta = { ...current.ai_meta, confirmed: true };
    if (body.local_date !== undefined || body.time !== undefined) {
      const curLocal = new Intl.DateTimeFormat("en-GB", { timeZone: current.timezone, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(current.logged_at));
      const t = resolveLogTime(profile, body.local_date ?? current.local_date, body.time ?? curLocal, current.meal_type);
      entryPatch.logged_at = t.logged_at;
      entryPatch.local_date = t.local_date;
      entryPatch.timezone = t.timezone;
    }
    if (body.ingredients) {
      ingredients = toIngredientRows(body.ingredients);
      entryPatch.source = deriveEntrySource(body.ingredients);
    }
  }

  check(await supabase.rpc("save_food_entry", { p_entry: entryPatch, p_ingredients: ingredients, p_expected_version: body.version }));
  return ok({ entry: await getEntry(supabase, id) });
});

/** Soft delete (restorable via /restore for undo). Photo files are removed by cleanup. */
export const DELETE = handler(async (_req: Request, ctx: Ctx) => {
  const id = await idFrom(ctx);
  const { supabase } = await requireUser();
  const res = check(await supabase.from("food_entries").update({ deleted_at: new Date().toISOString() }).eq("id", id).is("deleted_at", null).select("id"));
  if (!res?.length) throw new HttpError(404, "not_found", "This meal no longer exists.");
  return ok({ deleted: true });
});
