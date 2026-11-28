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
  const body = await parseJson(req, z.object({ amount_ml: z.number().positive().max(5000) }));
  const water = check(await supabase.from("water_entries").update(body).eq("id", id).select("*").maybeSingle());
  if (!water) throw new HttpError(404, "not_found", "Not found.");
  return ok({ water });
});

export const DELETE = handler(async (_req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { supabase } = await requireUser();
  check(await supabase.from("water_entries").delete().eq("id", id));
  return ok({ deleted: true });
});
