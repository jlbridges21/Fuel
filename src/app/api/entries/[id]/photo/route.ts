import { check, handler, HttpError, ok, requireUser, uuid } from "@/lib/api";

/** Delete a meal's photo; the meal and its nutrition are kept. */
export const DELETE = handler(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid meal id.");
  const { supabase } = await requireUser();
  const photos = check(await supabase.from("food_entry_photos").select("id, storage_path").eq("entry_id", id).is("deleted_at", null));
  if (!photos?.length) return ok({ deleted: 0 });
  const paths = photos.map((p: { storage_path: string }) => p.storage_path);
  const { error } = await supabase.storage.from("meal-photos").remove(paths);
  if (error) throw new HttpError(502, "storage", "Couldn't delete the photo. Please try again.");
  check(await supabase.from("food_entry_photos").update({ deleted_at: new Date().toISOString() }).in("id", photos.map((p: { id: string }) => p.id)));
  return ok({ deleted: paths.length });
});
