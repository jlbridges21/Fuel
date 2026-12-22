import { createClient as createPlainClient } from "@supabase/supabase-js";
import { z } from "zod";
import { deleteUserCompletely } from "@/lib/account";
import { appleSubject, exchangeAppleCode, verifyFreshAppleIdentity } from "@/lib/apple";
import { handler, HttpError, logAppError, ok, parseJson, requireUser } from "@/lib/api";
import { serverEnv } from "@/lib/env";

const schema = z.object({
  confirm: z.literal("DELETE"),
  password: z.string().min(1).max(200).optional(),
  /** From a new Apple sheet shown for this deletion. */
  apple: z.object({ identityToken: z.string().max(5000), nonce: z.string().min(16).max(200), authorizationCode: z.string().max(2000).optional() }).optional(),
});

/**
 * Delete the signed-in user's account and all associated data. Requires proving
 * it's them right now: their password, or Sign in with Apple again.
 */
export const DELETE = handler(async (req: Request) => {
  const { user, profile, supabase } = await requireUser();
  const body = await parseJson(req, schema);
  if (profile.role === "super_admin") {
    throw new HttpError(400, "admin", "The super-admin account can't be deleted from the app. Transfer admin access first (see README).");
  }

  let appleToken: string | null = null;
  if (body.apple) {
    const sub = appleSubject(user);
    if (!sub || !(await verifyFreshAppleIdentity(body.apple.identityToken, body.apple.nonce, sub))) {
      throw new HttpError(403, "apple_mismatch", "That Apple Account doesn't match this one. Use the Apple Account you signed up with.");
    }
    if (body.apple.authorizationCode) appleToken = await exchangeAppleCode(body.apple.authorizationCode).catch(() => null);
  } else if (body.password) {
    // Verify the password with a throwaway client (doesn't touch the current session).
    const verifier = createPlainClient(serverEnv.supabaseUrl, serverEnv.supabasePublishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error: authErr } = await verifier.auth.signInWithPassword({ email: user.email!, password: body.password });
    // Not 401: that would mean "signed out" to the app.
    if (authErr) throw new HttpError(403, "bad_password", "That password isn't correct.");
    await verifier.auth.signOut({ scope: "local" }).catch(() => undefined);
  } else {
    throw new HttpError(400, "confirm_identity", "Confirm it's you to delete the account.");
  }

  let result: { apple: string };
  try {
    result = await deleteUserCompletely(user.id, { appleToken });
  } catch (e) {
    await logAppError("app", "Account deletion failed", { userId: user.id, detail: { reason: e instanceof Error ? e.message.slice(0, 100) : "unknown" } });
    throw new HttpError(500, "delete_failed", "We couldn't finish deleting your account. Please try again.");
  }
  await supabase.auth.signOut().catch(() => undefined);
  return ok({ deleted: true, appleAccess: result.apple });
});
