import { handler, ok, parseJson } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner, requireStaff } from "@/lib/ops/auth";
import { getOpsSettings, opsSettingsSchema, saveOpsSettings } from "@/lib/ops/state";
import { opsEnv } from "@/lib/env";

/** Sending defaults, store fees and alert thresholds. Read: staff. Write: owners (audited). */
export const GET = handler(async () => {
  await requireStaff();
  return ok({
    settings: await getOpsSettings(),
    sender: { from: opsEnv.emailFrom ?? null, replyTo: opsEnv.emailReplyTo ?? null, postalAddressSet: Boolean(opsEnv.companyPostalAddress) },
  });
});

export const PUT = handler(async (req: Request) => {
  const ctx = await requireOwner();
  const next = await parseJson(req, opsSettingsSchema);
  const before = await getOpsSettings();
  await saveOpsSettings(next);
  await audit(ctx, { action: "settings.update", targetType: "settings", targetId: "ops", before, after: next }, req);
  return ok({ settings: next });
});
