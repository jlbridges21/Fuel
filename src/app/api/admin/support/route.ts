import { handler, ok, requireAdmin } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/server";

/** All feedback/support messages for the shared admin inbox, newest first. */
export const GET = handler(async () => {
  await requireAdmin();
  const admin = createAdminClient();
  const { data: rows } = await admin.from("support_messages").select("id, user_id, category, body, page, user_agent, status, created_at, read_at, resolved_at").order("created_at", { ascending: false }).limit(200);
  const ids = [...new Set((rows ?? []).map((r) => r.user_id))];
  const { data: people } = ids.length ? await admin.from("profiles").select("id, email, display_name").in("id", ids) : { data: [] };
  const who = new Map((people ?? []).map((p) => [p.id, p]));
  return ok({
    messages: (rows ?? []).map((r) => ({ ...r, user: who.get(r.user_id) ? { email: who.get(r.user_id)!.email, name: who.get(r.user_id)!.display_name } : null })),
    unread: (rows ?? []).filter((r) => r.status === "unread").length,
  });
});
