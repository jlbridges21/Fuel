import { HttpError, check, handler, ok } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner } from "@/lib/ops/auth";
import { loadBroadcast } from "@/lib/ops/messaging/broadcasts";
import { createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** Stop a scheduled or in-progress broadcast. Messages already sent stay sent. */
export const POST = handler(async (req: Request, { params }: Ctx) => {
  const ctx = await requireOwner();
  const { id } = await params;
  const before = await loadBroadcast(id);
  if (before.status !== "scheduled" && before.status !== "sending") throw new HttpError(409, "not_cancellable", "Only scheduled or sending broadcasts can be cancelled.");
  const row = check(await createAdminClient().from("broadcasts").update({ status: "cancelled" }).eq("id", id).in("status", ["scheduled", "sending"]).select("*").maybeSingle());
  if (!row) throw new HttpError(409, "conflict", "The broadcast changed meanwhile. Refresh and try again.");
  await audit(ctx, { action: "broadcast.cancel", targetType: "broadcast", targetId: id, before: { status: before.status, sent_count: before.sent_count }, after: { status: "cancelled" } }, req);
  return ok({ broadcast: row });
});
