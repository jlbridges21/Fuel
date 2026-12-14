import { HttpError, handler, ok } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner } from "@/lib/ops/auth";
import { channelConfigured, loadBroadcast, pushContentSchema } from "@/lib/ops/messaging/broadcasts";
import { sendEmail, sendPush } from "@/lib/ops/messaging/send";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** Send this broadcast's content to the signed-in owner only (category "test"). */
export const POST = handler(async (req: Request, { params }: Ctx) => {
  const ctx = await requireOwner();
  const { id } = await params;
  const b = await loadBroadcast(id);
  if (!channelConfigured(b.channel)) {
    throw new HttpError(503, "not_configured", b.channel === "email" ? "Email isn't configured. Add RESEND_API_KEY and EMAIL_FROM." : "Push isn't configured. Add the VAPID keys.");
  }
  let result;
  if (b.channel === "email") {
    if (!b.template_id) throw new HttpError(400, "invalid", "Pick a template first.");
    result = await sendEmail({ userId: ctx.profile.id, templateId: b.template_id, category: "test", broadcastId: b.id });
  } else {
    const push = pushContentSchema.safeParse(b.push);
    if (!push.success) throw new HttpError(400, "invalid", "Add a push title and message first.");
    result = await sendPush({ userId: ctx.profile.id, ...push.data, category: "test", broadcastId: b.id });
  }
  await audit(ctx, { action: "broadcast.test_send", targetType: "broadcast", targetId: id, after: { status: result.status, skip_reason: result.skipReason ?? null } }, req);
  if (result.status === "skipped") {
    const msg =
      result.skipReason === "no_push_subscription"
        ? "Turn on push notifications on one of your devices first."
        : result.skipReason === "suppressed"
          ? "Your address is on the suppression list."
          : result.error ?? `Not sent (${result.skipReason}).`;
    throw new HttpError(result.skipReason === "not_configured" ? 503 : 400, result.skipReason ?? "skipped", msg);
  }
  if (result.status === "failed") throw new HttpError(502, "send_failed", result.error ?? "Send failed.");
  return ok({ ok: true, to: b.channel === "email" ? ctx.profile.email : "your devices" });
});
