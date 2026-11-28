import { check, handler, HttpError, ok, requireUser, uuid } from "@/lib/api";
import { getEntry } from "@/lib/meals";

export const POST = handler(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid meal id.");
  const { supabase } = await requireUser();
  const res = check(await supabase.from("food_entries").update({ deleted_at: null }).eq("id", id).not("deleted_at", "is", null).select("id"));
  if (!res?.length) throw new HttpError(404, "not_found", "Nothing to restore.");
  return ok({ entry: await getEntry(supabase, id) });
});
