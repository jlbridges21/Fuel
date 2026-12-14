import { handler, ok, parseJson } from "@/lib/api";
import { requireStaff } from "@/lib/ops/auth";
import { idParam, type IdRouteContext } from "@/lib/ops/params";
import { replyToSupport, supportReplySchema } from "@/lib/ops/support";

/** Reply to a support message (emailed when Resend is configured, otherwise saved as a note). Audited. */
export const POST = handler(async (req: Request, routeCtx: IdRouteContext) => {
  const ctx = await requireStaff();
  const id = await idParam(routeCtx, "message id");
  const body = await parseJson(req, supportReplySchema);
  return ok(await replyToSupport(ctx, id, body, req));
});
