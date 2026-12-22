import { z } from "zod";
import { appleSubject, exchangeAppleCode, saveAppleToken } from "@/lib/apple";
import { handler, HttpError, logAppError, ok, parseJson, requireUser } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/server";

/**
 * Called by the app right after Sign in with Apple. Saves the name (Apple sends
 * it only the first time) and the token needed to revoke access on deletion.
 */
export const POST = handler(async (req: Request) => {
  const { user, profile } = await requireUser();
  const body = await parseJson(req, z.object({ authorizationCode: z.string().min(1).max(2000).optional(), name: z.string().trim().min(1).max(60).optional() }));
  if (!appleSubject(user)) throw new HttpError(400, "not_apple", "This account doesn't use Sign in with Apple.");

  if (body.name && !profile.display_name?.trim()) {
    await createAdminClient().from("profiles").update({ display_name: body.name }).eq("id", user.id);
  }
  let revocable = false;
  if (body.authorizationCode) {
    try {
      const token = await exchangeAppleCode(body.authorizationCode);
      if (token) {
        await saveAppleToken(user.id, token);
        revocable = true;
      }
    } catch (e) {
      // Signing in still works; deletion asks for Apple again and gets a fresh token.
      await logAppError("app", "Apple token exchange failed", { userId: user.id, detail: { reason: e instanceof Error ? e.message.slice(0, 100) : "unknown" } });
    }
  }
  return ok({ saved: true, revocable });
});
