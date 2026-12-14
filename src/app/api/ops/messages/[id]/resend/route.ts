import { z } from "zod";
import { HttpError, handler, ok, parseJson, uuid } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireStaff } from "@/lib/ops/auth";
import { resendMessage } from "@/lib/ops/messaging/send";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** Resend a transactional message to the same user (Staff + Owner). Audited. */
export const POST = handler(async (req: Request, { params }: Ctx) => {
  const ctx = await requireStaff();
  const { id } = await params;
  if (!uuid.safeParse(id).success) throw new HttpError(404, "not_found", "Message not found.");
  const { reason } = await parseJson(req, z.object({ reason: z.string().trim().max(500).optional() }));
  const result = await resendMessage(id);
  await audit(ctx, { action: "message.resend", targetType: "message_log", targetId: id, after: { status: result.status, skip_reason: result.skipReason ?? null, new_message_id: result.messageId ?? null }, reason: reason ?? null }, req);
  return ok(result);
});
