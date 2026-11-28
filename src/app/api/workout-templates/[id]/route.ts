import { check, handler, HttpError, ok, parseJson, requireUser, uuid } from "@/lib/api";
import { templateSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };
async function idOf(ctx: Ctx) {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid id.");
  return id;
}

export const PATCH = handler(async (req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { supabase } = await requireUser();
  const b = await parseJson(req, templateSchema.partial());
  return ok({ template: check(await supabase.from("workout_templates").update(b).eq("id", id).select("*").maybeSingle()) });
});

export const DELETE = handler(async (_req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { supabase } = await requireUser();
  check(await supabase.from("workout_templates").delete().eq("id", id));
  return ok({ deleted: true });
});
