import { z } from "zod";
import { handler, HttpError, ok, parseJson, requireAdmin, uuid } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/server";

const schema = z.object({ status: z.enum(["unread", "read", "resolved"]) });

/** Mark a message read / unread / resolved (shared across admins). */
export const PATCH = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requireAdmin();
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid message id.");
  const { status } = await parseJson(req, schema);
  const now = new Date().toISOString();
  const patch = { status, read_at: status === "unread" ? null : now, resolved_at: status === "resolved" ? now : null };
  const { error } = await createAdminClient().from("support_messages").update(patch).eq("id", id);
  if (error) throw new HttpError(500, "update_failed", "Couldn't update the message.");
  return ok({ ok: true });
});
