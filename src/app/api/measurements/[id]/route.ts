import { check, handler, HttpError, ok, requireUser, uuid } from "@/lib/api";

export const DELETE = handler(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid id.");
  const { supabase } = await requireUser();
  check(await supabase.from("body_measurements").delete().eq("id", id));
  return ok({ deleted: true });
});
