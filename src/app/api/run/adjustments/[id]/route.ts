import { z } from "zod";
import { handler, HttpError, ok, parseJson, requireRunUser, uuid } from "@/lib/api";
import { decideAdjustment } from "@/lib/run/server";

type Ctx = { params: Promise<{ id: string }> };

/** Approve, decline or undo an adjustment (approval required for major changes). */
export const POST = handler(async (req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid id.");
  const { profile, supabase } = await requireRunUser();
  const b = await parseJson(req, z.object({ action: z.enum(["approve", "decline", "undo"]) }));
  return ok(await decideAdjustment(supabase, profile, id, b.action));
});
