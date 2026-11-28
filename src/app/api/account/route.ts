import { z } from "zod";
import { deleteUserCompletely } from "@/lib/account";
import { handler, HttpError, logAppError, ok, parseJson, requireUser } from "@/lib/api";
import { createClient as createPlainClient } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/env";

/**
 * Delete the signed-in user's account and all associated data.
 * Requires re-entering the password (recent authentication).
 */
export const DELETE = handler(async (req: Request) => {
  const { user, profile, supabase } = await requireUser();
  const { password, confirm } = await parseJson(req, z.object({ password: z.string().min(1).max(200), confirm: z.literal("DELETE") }));
  void confirm;
  // Verify the password with a throwaway client (doesn't touch the cookie session).
  const verifier = createPlainClient(serverEnv.supabaseUrl, serverEnv.supabasePublishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: authErr } = await verifier.auth.signInWithPassword({ email: user.email!, password });
  if (authErr) throw new HttpError(401, "bad_password", "That password isn't correct.");
  await verifier.auth.signOut().catch(() => undefined);

  if (profile.role === "super_admin") {
    throw new HttpError(400, "admin", "The super-admin account can't be deleted from the app. Transfer admin access first (see README).");
  }
  try {
    await deleteUserCompletely(user.id);
  } catch (e) {
    await logAppError("app", "Account deletion failed", { userId: user.id, detail: { reason: e instanceof Error ? e.message.slice(0, 100) : "unknown" } });
    throw new HttpError(500, "delete_failed", "We couldn't finish deleting your account. Please try again.");
  }
  await supabase.auth.signOut().catch(() => undefined);
  return ok({ deleted: true });
});
