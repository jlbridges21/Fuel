import { z } from "zod";
import { handler, ok, parseJson, uuid } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner } from "@/lib/ops/auth";
import { enrollUser } from "@/lib/ops/automations/api";
import { idParam } from "@/lib/ops/automations/service";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const REASONS: Record<string, string> = {
  not_active: "Activate the flow first (it must be published and active).",
  already_enrolled: "They're already in this flow.",
  disabled: "That account is disabled.",
  no_user: "User not found.",
  no_trigger: "The published version has no trigger.",
};

/** Enroll one user now, e.g. yourself as a test (Owner). Real sends follow. Audited. */
export const POST = handler(async (req: Request, ctx: Ctx) => {
  const opsCtx = await requireOwner();
  const id = idParam((await ctx.params).id);
  const body = await parseJson(req, z.object({ user_id: uuid, reason: z.string().trim().max(500).optional() }));
  const result = await enrollUser(id, body.user_id, { reason: "manual" });
  if (result.enrolled) {
    await audit(opsCtx, { action: "automation.enroll", targetType: "automation_flow", targetId: id, after: { user_id: body.user_id, enrollment_id: result.enrollmentId }, reason: body.reason ?? "test enrollment" }, req);
  }
  return ok({ ...result, message: result.enrolled ? "Enrolled. The next engine run (within 5 minutes) starts their journey." : (REASONS[result.reason ?? ""] ?? "Not enrolled.") });
});
