import { z } from "zod";
import { buildCoachContext } from "@/lib/coach";
import { runEnabledFor } from "@/lib/run/access";
import { runContextForNutritionCoach } from "@/lib/run/coach";
import { aiErrorResponse } from "@/lib/ai/errors";
import { COACH_SYSTEM } from "@/lib/ai/prompts";
import { loadSettings, runText } from "@/lib/ai/run";
import { check, handler, HttpError, ok, parseJson, requireUser } from "@/lib/api";

export const maxDuration = 60;

export const GET = handler(async () => {
  const { supabase } = await requireUser();
  return ok({ conversations: check(await supabase.from("coach_conversations").select("*").eq("context", "fuel").order("updated_at", { ascending: false }).limit(50)) });
});

/** Send a message to the coach. Context = deterministic summaries of the user's own data only. */
export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, z.object({ conversation_id: z.string().uuid().nullable().optional(), message: z.string().trim().min(1).max(2000) }));
  const settings = await loadSettings();

  let conversationId = body.conversation_id ?? null;
  if (conversationId) {
    const conv = check(await supabase.from("coach_conversations").select("id").eq("id", conversationId).maybeSingle());
    if (!conv) throw new HttpError(404, "not_found", "Conversation not found.");
  } else {
    const conv = check(await supabase.from("coach_conversations").insert({ user_id: profile.id, title: body.message.slice(0, 60) }).select("id").single());
    conversationId = (conv as { id: string }).id;
  }

  const history = (check(
    await supabase.from("coach_messages").select("role, content").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(settings.limits.coachHistoryMessages),
  ) ?? []).reverse() as Array<{ role: "user" | "assistant"; content: string }>;

  check(await supabase.from("coach_messages").insert({ conversation_id: conversationId, user_id: profile.id, role: "user", content: body.message }));

  let data = await buildCoachContext(supabase, profile);
  // Planned training from Fuel Run, only when the question is about training/fueling for it.
  if (runEnabledFor(profile.role) && /\b(run|runs|running|race|training|workout|long run|marathon|5k|10k)\b/i.test(body.message)) {
    const runCtx = await runContextForNutritionCoach(supabase, profile).catch(() => null);
    if (runCtx) data = JSON.stringify({ ...JSON.parse(data), upcoming_training: runCtx });
  }
  const turns = [
    ...history.map((h) => ({ role: h.role, content: h.content.slice(0, 2000) })),
    { role: "user" as const, content: `<DATA>\n${data}\n</DATA>\n\nQuestion: ${body.message}` },
  ];
  // Providers require alternating turns starting with user.
  while (turns.length && turns[0].role !== "user") turns.shift();

  try {
    const { text } = await runText({ feature: "coach", userId: profile.id, system: COACH_SYSTEM, turns, minOutputTokens: 2500 });
    const reply = text || "Sorry — I couldn't come up with an answer. Please try rephrasing.";
    check(await supabase.from("coach_messages").insert({ conversation_id: conversationId, user_id: profile.id, role: "assistant", content: reply.slice(0, 20000) }));
    await supabase.from("coach_conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);
    return ok({ conversation_id: conversationId, reply });
  } catch (e) {
    const res = aiErrorResponse(e);
    const json = await res.clone().json().catch(() => ({}));
    return Response.json({ ...json, conversation_id: conversationId }, { status: res.status });
  }
});

/** Clear all coach history. */
export const DELETE = handler(async () => {
  const { profile, supabase } = await requireUser();
  check(await supabase.from("coach_conversations").delete().eq("user_id", profile.id).eq("context", "fuel"));
  return ok({ deleted: true });
});
