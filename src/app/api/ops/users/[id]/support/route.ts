import { handler, ok } from "@/lib/api";
import { requireStaff } from "@/lib/ops/auth";
import { idParam, type IdRouteContext } from "@/lib/ops/params";
import { userSupportThreads } from "@/lib/ops/support";

/** One user's support messages with replies. Reply via POST /api/ops/support/[id]/reply. */
export const GET = handler(async (_req: Request, routeCtx: IdRouteContext) => {
  await requireStaff();
  const id = await idParam(routeCtx, "user id");
  return ok({ threads: await userSupportThreads(id) });
});
