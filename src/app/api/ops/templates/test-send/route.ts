import { z } from "zod";
import { HttpError, handler, ok, parseJson } from "@/lib/api";
import { opsIntegrations } from "@/lib/env";
import { audit } from "@/lib/ops/audit";
import { requireOwner } from "@/lib/ops/auth";
import { sendEmail } from "@/lib/ops/messaging/send";

export const dynamic = "force-dynamic";

const schema = z.object({ template_id: z.string().uuid() });

/** Send the saved template to the signed-in owner (category "test"). */
export const POST = handler(async (req: Request) => {
  const ctx = await requireOwner();
  const { template_id } = await parseJson(req, schema);
  if (!opsIntegrations.email) throw new HttpError(503, "not_configured", "Email isn't configured. Add RESEND_API_KEY and EMAIL_FROM.");
  const result = await sendEmail({ userId: ctx.profile.id, templateId: template_id, category: "test", vars: {} });
  await audit(ctx, { action: "template.test_send", targetType: "email_template", targetId: template_id, after: { to: ctx.profile.email, status: result.status, skip_reason: result.skipReason ?? null } }, req);
  if (result.status === "skipped") {
    const why: Record<string, string> = {
      missing_template: "Save the template first (or it was archived).",
      suppressed: "Your address is on the suppression list (an earlier bounce or spam report).",
      not_configured: result.error ?? "Email isn't fully configured.",
      no_email: "Your account has no email address.",
    };
    throw new HttpError(result.skipReason === "not_configured" ? 503 : 400, result.skipReason ?? "skipped", why[result.skipReason ?? ""] ?? `Not sent (${result.skipReason}).`);
  }
  if (result.status === "failed") throw new HttpError(502, "send_failed", result.error ?? "Resend rejected the email.");
  return ok({ ok: true, to: ctx.profile.email, messageId: result.messageId });
});
