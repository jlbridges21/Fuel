import { check, handler, ok, requireUser } from "@/lib/api";
import { newPairingCode, sha256 } from "@/lib/health/crypto";
import { createAdminClient } from "@/lib/supabase/server";

/** Create a short-lived, single-use pairing code for the Point & Eat Health Sync Shortcut. */
export const POST = handler(async () => {
  const { profile } = await requireUser();
  const admin = createAdminClient();
  // Invalidate any outstanding codes for this user.
  await admin.from("health_pairing_codes").delete().eq("user_id", profile.id).is("redeemed_at", null);
  const code = newPairingCode();
  const expires = new Date(Date.now() + 15 * 60_000).toISOString();
  check(await admin.from("health_pairing_codes").insert({ user_id: profile.id, code_hash: sha256(code), expires_at: expires }));
  await admin.from("health_integrations").upsert(
    { user_id: profile.id, provider: "apple_health", method: "shortcut", status: "pending", updated_at: new Date().toISOString() },
    { onConflict: "user_id,provider", ignoreDuplicates: true },
  );
  return ok({ code, expires_at: expires });
});
