import { check, handler, ok, parseJson, requireUser } from "@/lib/api";
import { attachPhotos, getEntry, resolveLogTime, saveNewEntry } from "@/lib/meals";
import { createEntryInput } from "@/lib/validation";

/** Non-AI logging: manual entry, search, barcode, confirmed label, favorites, repeats. */
export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, createEntryInput);
  const time = resolveLogTime(profile, body.local_date, body.time, body.meal_type);
  const res = await saveNewEntry(supabase, {
    client_request_id: body.client_request_id,
    name: body.name,
    description: body.description,
    time,
    method: body.method,
    serving_multiplier: body.serving_multiplier,
    confidence: body.method === "manual" ? null : undefined,
    ai_meta: body.ai_meta,
    notes: body.notes,
    ingredients: body.ingredients,
  });
  if (body.photo_path && !res.duplicate) await attachPhotos(supabase, profile.id, res.id, [body.photo_path]);
  if (body.favorite_id && !res.duplicate) {
    const fav = await supabase.from("favorite_foods").select("use_count").eq("id", body.favorite_id).maybeSingle();
    if (fav.data) {
      check(
        await supabase
          .from("favorite_foods")
          .update({ use_count: (fav.data.use_count ?? 0) + 1, last_used_at: new Date().toISOString() })
          .eq("id", body.favorite_id),
      );
    }
  }
  return ok({ entry: await getEntry(supabase, res.id), duplicate: res.duplicate });
});
