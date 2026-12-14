import "server-only";
import { track } from "../../events";
import { createAdminClient } from "../../supabase/server";

/** Current marketing email preference (default: opted in). */
export async function getMarketingOptIn(userId: string): Promise<boolean> {
  const { data } = await createAdminClient().from("email_preferences").select("marketing_opt_in").eq("user_id", userId).maybeSingle();
  return data ? data.marketing_opt_in !== false : true;
}

/**
 * Turn marketing email on/off for a user. source: "link" (unsubscribe page),
 * "one_click" (List-Unsubscribe-Post), "admin" (staff on request), "app".
 * Tracks email_unsubscribed / email_resubscribed only when the value changes.
 */
export async function setMarketingOptIn(userId: string, optIn: boolean, source: string, messageId?: string | null): Promise<{ changed: boolean; optIn: boolean }> {
  const admin = createAdminClient();
  const before = await getMarketingOptIn(userId);
  const { error } = await admin
    .from("email_preferences")
    .upsert({ user_id: userId, marketing_opt_in: optIn, source: source.slice(0, 50), updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) throw new Error(`Couldn't save the preference: ${error.message}`);
  if (!optIn && messageId) {
    await admin.from("message_log").update({ unsubscribed_at: new Date().toISOString() }).eq("id", messageId).eq("user_id", userId).is("unsubscribed_at", null);
  }
  if (before !== optIn) {
    await track(userId, optIn ? "email_resubscribed" : "email_unsubscribed", { source: source.slice(0, 50), message_id: messageId ?? null });
  }
  return { changed: before !== optIn, optIn };
}
