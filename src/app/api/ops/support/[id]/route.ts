import { handler, ok, parseJson } from "@/lib/api";
import { opsIntegrations } from "@/lib/env";
import { requireStaff } from "@/lib/ops/auth";
import { idParam, type IdRouteContext } from "@/lib/ops/params";
import { getSupportMessage, repliesFor, setSupportStatus, supportStatusSchema } from "@/lib/ops/support";
import { createAdminClient } from "@/lib/supabase/server";

/** One support thread: the message, the sender, replies and their other recent messages. */
export const GET = handler(async (_req: Request, routeCtx: IdRouteContext) => {
  await requireStaff();
  const id = await idParam(routeCtx, "message id");
  const msg = await getSupportMessage(id);
  const admin = createAdminClient();
  const [user, replies, others] = await Promise.all([
    admin
      .from("profiles")
      .select("id, email, display_name, plan, created_at")
      .eq("id", msg.user_id)
      .maybeSingle()
      .then((r) => r.data ?? null),
    repliesFor([id]),
    admin
      .from("support_messages")
      .select("id, category, status, created_at")
      .eq("user_id", msg.user_id)
      .neq("id", id)
      .order("created_at", { ascending: false })
      .limit(10)
      .then((r) => r.data ?? []),
  ]);
  return ok({ message: msg, user, replies: replies.get(id) ?? [], others, emailConfigured: opsIntegrations.email });
});

/** Mark unread / read / resolved. Audited. */
export const PATCH = handler(async (req: Request, routeCtx: IdRouteContext) => {
  const ctx = await requireStaff();
  const id = await idParam(routeCtx, "message id");
  const body = await parseJson(req, supportStatusSchema);
  const message = await setSupportStatus(ctx, id, body.status, req, body.reason);
  return ok({ message });
});
