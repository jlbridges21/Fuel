import { check, handler, HttpError, ok, uuid } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner } from "@/lib/ops/auth";
import { createAdminClient } from "@/lib/supabase/server";

/** Delete one marketing spend row (Owner only). Audited with the deleted row. */
export const DELETE = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const viewer = await requireOwner();
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid id.");
  const admin = createAdminClient();
  const before = check(await admin.from("marketing_spend").select("id, spend_date, channel, amount_usd, notes").eq("id", id).maybeSingle());
  if (!before) throw new HttpError(404, "not_found", "That row was already deleted.");
  check(await admin.from("marketing_spend").delete().eq("id", id));
  await audit(viewer, { action: "spend.delete", targetType: "marketing_spend", targetId: id, before }, req);
  return ok({ ok: true });
});
