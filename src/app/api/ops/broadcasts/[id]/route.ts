import { HttpError, check, handler, ok, parseJson } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner } from "@/lib/ops/auth";
import { broadcastInputSchema, broadcastProblems, loadBroadcast } from "@/lib/ops/messaging/broadcasts";
import { createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = handler(async (_req: Request, { params }: Ctx) => {
  await requireOwner();
  const { id } = await params;
  const b = await loadBroadcast(id);
  return ok({ broadcast: b, problems: await broadcastProblems(b) });
});

/** Edit a draft. Editing a scheduled broadcast moves it back to draft (it must be confirmed again). */
export const PATCH = handler(async (req: Request, { params }: Ctx) => {
  const ctx = await requireOwner();
  const { id } = await params;
  const before = await loadBroadcast(id);
  if (before.status !== "draft" && before.status !== "scheduled") throw new HttpError(409, "locked", "Only drafts and scheduled broadcasts can be edited.");
  const body = await parseJson(req, broadcastInputSchema.partial());
  const channel = body.channel ?? before.channel;
  const patch: Record<string, unknown> = { ...body, status: "draft", scheduled_at: null };
  if (channel === "email") patch.push = null;
  else patch.template_id = null;
  const row = check(await createAdminClient().from("broadcasts").update(patch).eq("id", id).in("status", ["draft", "scheduled"]).select("*").single());
  await audit(ctx, { action: "broadcast.update", targetType: "broadcast", targetId: id, before, after: row }, req);
  return ok({ broadcast: row });
});

export const DELETE = handler(async (req: Request, { params }: Ctx) => {
  const ctx = await requireOwner();
  const { id } = await params;
  const before = await loadBroadcast(id);
  if (before.status !== "draft") throw new HttpError(409, "locked", "Only drafts can be deleted. Cancel a scheduled broadcast instead.");
  check(await createAdminClient().from("broadcasts").delete().eq("id", id).eq("status", "draft"));
  await audit(ctx, { action: "broadcast.delete", targetType: "broadcast", targetId: id, before }, req);
  return ok({ ok: true });
});
