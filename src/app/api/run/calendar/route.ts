import { createHash, randomBytes } from "crypto";
import { check, handler, ok, requireUser } from "@/lib/api";
import { serverEnv } from "@/lib/env";

/**
 * Private calendar subscription link. Only a SHA-256 hash of the token is
 * stored; the link shows workout titles, dates and targets — nothing else.
 */
export const POST = handler(async () => {
  const { profile, supabase } = await requireUser();
  const token = randomBytes(24).toString("base64url");
  const hash = createHash("sha256").update(token).digest("hex");
  check(await supabase.from("runner_profiles").update({ calendar_token_hash: hash }).eq("user_id", profile.id));
  return ok({ url: `${serverEnv.appUrl}/api/run/calendar/${token}`, webcal: `${serverEnv.appUrl.replace(/^https?:/, "webcal:")}/api/run/calendar/${token}` });
});

export const DELETE = handler(async () => {
  const { profile, supabase } = await requireUser();
  check(await supabase.from("runner_profiles").update({ calendar_token_hash: null }).eq("user_id", profile.id));
  return ok({ revoked: true });
});
