import { check, handler, HttpError, ok, requireUser, uuid } from "@/lib/api";

type Ctx = { params: Promise<{ id: string }> };
async function idOf(ctx: Ctx) {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid id.");
  return id;
}

export const GET = handler(async (_req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { supabase } = await requireUser();
  const conv = check(await supabase.from("coach_conversations").select("*").eq("id", id).maybeSingle());
  if (!conv) throw new HttpError(404, "not_found", "Conversation not found.");
  const messages = check(await supabase.from("coach_messages").select("id, role, content, created_at").eq("conversation_id", id).order("created_at").limit(200));
  return ok({ conversation: conv, messages });
});

export const DELETE = handler(async (_req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { supabase } = await requireUser();
  check(await supabase.from("coach_conversations").delete().eq("id", id));
  return ok({ deleted: true });
});
