import { z } from "zod";
import { handler, ok, parseJson } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireStaff } from "@/lib/ops/auth";
import { ALERT_KEYS } from "@/lib/ops/notify-config";
import { createAdminClient } from "@/lib/supabase/server";

const schema = z.object({
  digest_frequency: z.enum(["off", "daily", "weekly", "monthly"]),
  digest_channel: z.enum(["email", "push", "both"]),
  send_hour: z.number().int().min(0).max(23),
  weekly_day: z.number().int().min(0).max(6),
  alerts: z.object(Object.fromEntries(ALERT_KEYS.map((k) => [k, z.boolean()])) as Record<(typeof ALERT_KEYS)[number], z.ZodBoolean>),
});

const COLUMNS = "digest_frequency, digest_channel, send_hour, weekly_day, alerts, last_digest_at";

/** Each Owner/Staff member's own digest + alert preferences. Defaults: monthly digest on, everything else off. */
export const GET = handler(async () => {
  const ctx = await requireStaff();
  const admin = createAdminClient();
  await admin.from("admin_notification_settings").upsert({ user_id: ctx.profile.id }, { onConflict: "user_id", ignoreDuplicates: true });
  const { data, error } = await admin.from("admin_notification_settings").select(COLUMNS).eq("user_id", ctx.profile.id).single();
  if (error) throw error;
  return ok({ settings: data, timezone: ctx.profile.timezone });
});

export const PUT = handler(async (req: Request) => {
  const ctx = await requireStaff();
  const body = await parseJson(req, schema);
  const admin = createAdminClient();
  const { data: before } = await admin.from("admin_notification_settings").select(COLUMNS).eq("user_id", ctx.profile.id).maybeSingle();
  const { data, error } = await admin
    .from("admin_notification_settings")
    .upsert({ user_id: ctx.profile.id, ...body, updated_at: new Date().toISOString() }, { onConflict: "user_id" })
    .select(COLUMNS)
    .single();
  if (error) throw error;
  await audit(ctx, { action: "notifications.update", targetType: "user", targetId: ctx.profile.id, before, after: body }, req);
  return ok({ settings: data });
});
