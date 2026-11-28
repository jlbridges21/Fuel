import { z } from "zod";
import { handler, HttpError, ok, parseJson, requireUser, uuid } from "@/lib/api";
import { resolveDuplicate } from "@/lib/activity/reconcile-server";

/** Resolve a duplicate pair: keep the imported record, the manual one, both, or just acknowledge the notice. */
export const POST = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid id.");
  const { profile, supabase } = await requireUser();
  const { action } = await parseJson(req, z.object({ action: z.enum(["keep_imported", "keep_manual", "keep_both", "ack"]) }));
  const d = await resolveDuplicate(supabase, profile.id, id, action);
  if (!d) throw new HttpError(404, "not_found", "Not found.");
  return ok({ resolved: action });
});
