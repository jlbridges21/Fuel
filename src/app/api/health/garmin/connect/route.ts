import { z } from "zod";
import { handler, HttpError, logAppError, ok, parseJson, requireUser } from "@/lib/api";
import { encrypt } from "@/lib/health/crypto";
import { GarminError, syncGarmin, validateKey } from "@/lib/health/garmin";
import { createAdminClient } from "@/lib/supabase/server";

/** Connect Garmin with the user's own Personal API key (validated, encrypted at rest). */
export const POST = handler(async (req: Request) => {
  const { profile } = await requireUser();
  const body = await parseJson(req, z.object({ apiKey: z.string().trim().min(10).max(500), expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }), 4000);
  try {
    await validateKey(body.apiKey);
  } catch (e) {
    const msg = e instanceof GarminError ? e.message : "Couldn't verify the key.";
    throw new HttpError(400, "garmin_invalid", msg);
  }
  const admin = createAdminClient();
  const { error } = await admin.from("health_integrations").upsert(
    {
      user_id: profile.id,
      provider: "garmin",
      method: "personal_api",
      status: "connected",
      encrypted_credentials: encrypt(body.apiKey),
      credential_expires_at: body.expiresOn ? new Date(body.expiresOn + "T12:00:00Z").toISOString() : null,
      last_error: null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,provider" },
  );
  if (error) throw error;
  try {
    const res = await syncGarmin(profile.id, 30);
    return ok({ connected: true, records: res.records });
  } catch (e) {
    await logAppError("app", "Garmin initial sync failed", { userId: profile.id, detail: { kind: e instanceof GarminError ? e.kind : "unknown" } });
    return ok({ connected: true, records: 0, warning: e instanceof GarminError ? e.message : "Connected, but the first sync failed. Try Sync Now." });
  }
});
