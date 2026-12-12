import { z } from "zod";
import { check, handler, HttpError, ok, parseJson, requireUser } from "@/lib/api";
import { sendPush, type PushSubRow } from "@/lib/push";
import { createAdminClient } from "@/lib/supabase/server";

const schema = z.object({
  category: z.enum(["question", "bug", "idea", "other"]).default("question"),
  body: z.string().trim().min(3, "Write a few words so we can help.").max(4000),
  page: z.string().max(200).nullable().optional(),
});

/** The signed-in user's own messages (newest first). */
export const GET = handler(async () => {
  const { supabase } = await requireUser();
  const messages = check(await supabase.from("support_messages").select("id, category, body, status, created_at").order("created_at", { ascending: false }).limit(20));
  return ok({ messages });
});

/** Send feedback or a support question to the Point & Eat team (admins). */
export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, schema);
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count } = await supabase.from("support_messages").select("id", { count: "exact", head: true }).gte("created_at", since);
  if ((count ?? 0) >= 10) throw new HttpError(429, "too_many", "You've sent a lot of messages today. We'll get back to you soon.");
  const ua = req.headers.get("user-agent")?.slice(0, 300) ?? null;
  const msg = check(await supabase.from("support_messages").insert({ user_id: profile.id, category: body.category, body: body.body, page: body.page ?? null, user_agent: ua }).select("id").single());

  // Let admins know right away (best effort; the inbox badge is the source of truth).
  try {
    const admin = createAdminClient();
    const { data: admins } = await admin.from("profiles").select("id").eq("role", "super_admin").eq("status", "active");
    const ids = (admins ?? []).map((a) => a.id).filter((id) => id !== profile.id);
    if (ids.length) {
      const { data: subs } = await admin.from("push_subscriptions").select("*").in("user_id", ids);
      if (subs?.length) await sendPush(subs as PushSubRow[], { title: "New Point & Eat message", body: `${body.category === "bug" ? "Bug report" : body.category === "idea" ? "Idea" : "Question"} from ${profile.display_name ?? "a user"}`, url: "/profile/support" });
    }
  } catch {
    /* ignore */
  }
  return ok({ id: msg?.id ?? null });
});
