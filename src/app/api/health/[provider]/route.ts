import { z } from "zod";
import { handler, HttpError, ok, parseJson, requireUser } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/server";

/** Disconnect an integration: revokes credentials; imported history kept unless deleteData. */
export const DELETE = handler(async (req: Request, ctx: { params: Promise<{ provider: string }> }) => {
  const { provider } = await ctx.params;
  if (provider !== "garmin" && provider !== "apple_health") throw new HttpError(400, "invalid", "Unknown integration.");
  const { profile } = await requireUser();
  const { deleteData } = await parseJson(req, z.object({ deleteData: z.boolean().default(false) }));
  const admin = createAdminClient();
  const now = new Date().toISOString();
  await admin.from("health_sync_credentials").update({ revoked_at: now }).eq("user_id", profile.id).is("revoked_at", null).in("integration_id", (await admin.from("health_integrations").select("id").eq("user_id", profile.id).eq("provider", provider)).data?.map((i) => i.id) ?? []);
  await admin.from("health_integrations").update({ status: "disconnected", encrypted_credentials: null, updated_at: now }).eq("user_id", profile.id).eq("provider", provider);
  if (deleteData) {
    await admin.from("daily_activity").delete().eq("user_id", profile.id).eq("source", provider);
    await admin.from("weight_entries").delete().eq("user_id", profile.id).eq("source", provider);
    await admin.from("exercise_entries").delete().eq("user_id", profile.id).eq("source", provider);
  }
  return ok({ disconnected: true });
});
