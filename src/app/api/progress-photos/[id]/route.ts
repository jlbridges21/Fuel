import { check, handler, HttpError, ok, requireUser, uuid } from "@/lib/api";

/** Permanently delete a progress photo (file + record). */
export const DELETE = handler(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid id.");
  const { supabase } = await requireUser();
  const row = check(await supabase.from("progress_photos").select("storage_path").eq("id", id).maybeSingle());
  if (!row) throw new HttpError(404, "not_found", "Photo not found.");
  const { error } = await supabase.storage.from("progress-photos").remove([row.storage_path]);
  if (error) throw new HttpError(502, "storage", "Couldn't delete the photo file. Please try again.");
  check(await supabase.from("progress_photos").delete().eq("id", id));
  return ok({ deleted: true });
});
