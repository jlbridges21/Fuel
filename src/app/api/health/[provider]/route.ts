import { z } from "zod";
import { handler, HttpError, ok, parseJson, requireUser } from "@/lib/api";
import { disconnectStrava } from "@/lib/health/strava";
import { createAdminClient } from "@/lib/supabase/server";

/** Disconnect an integration: revokes credentials; imported history kept unless deleteData. */
export const DELETE = handler(async (req: Request, ctx: { params: Promise<{ provider: string }> }) => {
  const { provider } = await ctx.params;
  if (provider !== "garmin" && provider !== "apple_health" && provider !== "strava") throw new HttpError(400, "invalid", "Unknown integration.");
  const { profile } = await requireUser();
  // Strava data may not be kept after access ends: revoke at Strava and always delete it.
  if (provider === "strava") return ok({ disconnected: true, ...(await disconnectStrava(profile.id)) });
  const { deleteData } = await parseJson(req, z.object({ deleteData: z.boolean().default(false) }));
  const admin = createAdminClient();
  const now = new Date().toISOString();
  await admin.from("health_sync_credentials").update({ revoked_at: now }).eq("user_id", profile.id).is("revoked_at", null).in("integration_id", (await admin.from("health_integrations").select("id").eq("user_id", profile.id).eq("provider", provider)).data?.map((i) => i.id) ?? []);
  await admin.from("health_integrations").update({ status: "disconnected", encrypted_credentials: null, updated_at: now }).eq("user_id", profile.id).eq("provider", provider);
  if (deleteData) {
    await admin.from("daily_activity").delete().eq("user_id", profile.id).eq("source", provider);
    await admin.from("weight_entries").delete().eq("user_id", profile.id).eq("source", provider);
    // Asked to be forgotten, so no undo copies either.
    await admin.from("deleted_items").delete().eq("user_id", profile.id).eq("kind", "weight").eq("data->>source", provider);
    await admin.from("exercise_entries").delete().eq("user_id", profile.id).eq("source", provider);
  }
  return ok({ disconnected: true });
});
