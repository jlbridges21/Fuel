import { z } from "zod";
import { check, handler, HttpError, ok, parseJson, requireUser, uuid } from "@/lib/api";

type Ctx = { params: Promise<{ id: string }> };
async function idOf(ctx: Ctx) {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid id.");
  return id;
}

export const PATCH = handler(async (req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { supabase } = await requireUser();
  const body = await parseJson(req, z.object({ value: z.string().trim().min(2).max(300).optional(), category: z.enum(["brand", "beverage", "preparation", "portion", "dietary", "other"]).optional(), status: z.literal("active").optional() }));
  const item = check(await supabase.from("user_food_preferences").update(body).eq("id", id).select("*").maybeSingle());
  if (!item) throw new HttpError(404, "not_found", "Not found.");
  return ok({ item });
});

export const DELETE = handler(async (_req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { supabase } = await requireUser();
  check(await supabase.from("user_food_preferences").delete().eq("id", id));
  return ok({ deleted: true });
});
