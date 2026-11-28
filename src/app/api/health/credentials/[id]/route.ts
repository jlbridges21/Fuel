import { handler, HttpError, ok, requireUser, uuid } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/server";

/** Revoke one Shortcut sync key (e.g. a lost phone). */
export const DELETE = handler(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid id.");
  const { profile } = await requireUser();
  await createAdminClient().from("health_sync_credentials").update({ revoked_at: new Date().toISOString() }).eq("id", id).eq("user_id", profile.id);
  return ok({ revoked: true });
});
