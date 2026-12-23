import { z } from "zod";
import { reconcileDates } from "@/lib/activity/reconcile-server";
import { check, handler, HttpError, ok, parseJson, requireUser, uuid } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/server";

/** Undo a deletion: puts back the very same row. Repeating it is harmless. */
export const POST = handler(async (req: Request) => {
  const { profile } = await requireUser();
  const { kind, id } = await parseJson(req, z.object({ kind: z.enum(["water", "weight", "exercise", "favorite"]), id: uuid }));
  const admin = createAdminClient();
  const item = check(await admin.rpc("restore_deleted_item", { p_user_id: profile.id, p_kind: kind, p_id: id })) as { local_date?: string } | null;
  if (!item) throw new HttpError(404, "not_found", "That's no longer available to restore.");
  if (kind === "exercise" && item.local_date) await reconcileDates(admin, profile.id, [item.local_date]);
  return ok({ item });
});
