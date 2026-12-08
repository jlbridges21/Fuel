import { z } from "zod";
import { aiErrorResponse } from "@/lib/ai/errors";
import { RUN_COACH_SYSTEM } from "@/lib/ai/prompts";
import { loadSettings, runStructured } from "@/lib/ai/run";
import { runCoachReplySchema, type RunCoachReply } from "@/lib/ai/schemas";
import { check, handler, HttpError, ok, parseJson, requireRunUser } from "@/lib/api";
import { addDaysIso, todayIn } from "@/lib/dates";
import { buildRunCoachContext } from "@/lib/run/coach";
import { checkRunAiQuota, getRunner } from "@/lib/run/server";

export const maxDuration = 60;

export const GET = handler(async () => {
  const { supabase } = await requireRunUser();
  return ok({ conversations: check(await supabase.from("coach_conversations").select("*").eq("context", "run").order("updated_at", { ascending: false }).limit(50)) });
});

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validate a coach-proposed action. The AI never writes data: a valid proposal
 * becomes a confirmation card; confirming calls the normal, validated endpoint
 * (which records the change in the plan's version history).
 */
async function validateAction(supabase: Awaited<ReturnType<typeof requireRunUser>>["supabase"], a: NonNullable<RunCoachReply["action"]>, today: string) {
  const workout = async () => {
    if (!a.workout_id || !/^[0-9a-f-]{36}$/.test(a.workout_id)) return null;
    const { data } = await supabase.from("scheduled_workouts").select("id, title, scheduled_date, status").eq("id", a.workout_id).eq("status", "scheduled").gte("scheduled_date", today).maybeSingle();
    return data;
  };
  switch (a.type) {
    case "move_workout": {
      const w = await workout();
      if (!w || !a.to_date || !ISO.test(a.to_date) || a.to_date < today) return null;
      return { type: a.type, summary: `Move ${w.title} from ${w.scheduled_date} to ${a.to_date}`, requests: [{ method: "PATCH", path: `/api/run/workouts/${w.id}`, body: { action: "move", to_date: a.to_date } }] };
    }
    case "ease_workout": {
      const w = await workout();
      if (!w) return null;
      return { type: a.type, summary: `Make ${w.title} (${w.scheduled_date}) about 20% easier`, requests: [{ method: "PATCH", path: `/api/run/workouts/${w.id}`, body: { action: "modify", factor: 0.8 } }] };
    }
    case "skip_workout": {
      const w = await workout();
      if (!w) return null;
      return { type: a.type, summary: `Skip ${w.title} on ${w.scheduled_date}`, requests: [{ method: "PATCH", path: `/api/run/workouts/${w.id}`, body: { action: "skip" } }] };
    }
    case "set_long_run_day": {
      if (!a.weekday || a.weekday < 1 || a.weekday > 7) return null;
      const name = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][a.weekday];
      return { type: a.type, summary: `Make ${name} your long-run day and rebuild upcoming weeks`, requests: [{ method: "PUT", path: "/api/run/profile", body: { availability: { longRunDay: a.weekday } } }, { method: "POST", path: "/api/run/plan", body: { action: "regenerate", reason: `Long-run day changed to ${name}` } }] };
    }
    case "pause_plan": {
      const days = Math.round(a.days ?? 0);
      if (days < 1 || days > 60) return null;
      return { type: a.type, summary: `Pause your plan for ${days} day${days === 1 ? "" : "s"}`, requests: [{ method: "POST", path: "/api/run/plan", body: { action: "pause", reason: "break", until: addDaysIso(today, days) } }] };
    }
    case "add_race": {
      if (!a.name || !a.date || !ISO.test(a.date) || a.date < today || !a.distance_km || a.distance_km <= 0 || a.distance_km > 400) return null;
      return { type: a.type, summary: `Add ${a.name} (${a.distance_km} km) on ${a.date} as a ${a.priority ?? "B"} race`, requests: [{ method: "POST", path: "/api/run/races", body: { name: a.name, race_date: a.date, distance_km: a.distance_km, priority: a.priority ?? "B", race_effort: "race" } }] };
    }
  }
  return null;
}

export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireRunUser();
  const body = await parseJson(req, z.object({ conversation_id: z.string().uuid().nullable().optional(), message: z.string().trim().min(1).max(2000) }));
  const runner = await getRunner(supabase);
  if (runner && !runner.ai_coaching) throw new HttpError(403, "ai_off", "AI coaching is turned off in your Fuel Run settings.");
  const settings = await loadSettings();
  await checkRunAiQuota(profile.id, settings.limits.runAiPerDay);

  let conversationId = body.conversation_id ?? null;
  if (conversationId) {
    const conv = check(await supabase.from("coach_conversations").select("id").eq("id", conversationId).eq("context", "run").maybeSingle());
    if (!conv) throw new HttpError(404, "not_found", "Conversation not found.");
  } else {
    const conv = check(await supabase.from("coach_conversations").insert({ user_id: profile.id, title: body.message.slice(0, 60), context: "run" }).select("id").single());
    conversationId = (conv as { id: string }).id;
  }
  const history = ((check(await supabase.from("coach_messages").select("role, content").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(settings.limits.coachHistoryMessages)) ?? []) as Array<{ role: "user" | "assistant"; content: string }>).reverse();
  check(await supabase.from("coach_messages").insert({ conversation_id: conversationId, user_id: profile.id, role: "user", content: body.message }));

  const data = await buildRunCoachContext(supabase, profile, body.message);
  const turns = [...history.map((h) => ({ role: h.role, content: h.content.slice(0, 2000) })), { role: "user" as const, content: `<DATA>\n${data}\n</DATA>\n\nQuestion: ${body.message}` }];
  while (turns.length && turns[0].role !== "user") turns.shift();
  try {
    const { data: out } = await runStructured({ feature: "run_coach", userId: profile.id, system: RUN_COACH_SYSTEM, turns, schema: runCoachReplySchema, schemaName: "run_coach_reply" });
    const reply = out.reply || "Sorry — I couldn't come up with an answer. Please try rephrasing.";
    const action = out.action ? await validateAction(supabase, out.action, todayIn(profile.timezone)) : null;
    check(await supabase.from("coach_messages").insert({ conversation_id: conversationId, user_id: profile.id, role: "assistant", content: reply.slice(0, 20000) }));
    await supabase.from("coach_conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);
    return ok({ conversation_id: conversationId, reply, action });
  } catch (e) {
    const res = aiErrorResponse(e);
    const json = await res.clone().json().catch(() => ({}));
    return Response.json({ ...json, conversation_id: conversationId }, { status: res.status });
  }
});

/** Clear Fuel Run coach history only. */
export const DELETE = handler(async () => {
  const { profile, supabase } = await requireRunUser();
  check(await supabase.from("coach_conversations").delete().eq("user_id", profile.id).eq("context", "run"));
  return ok({ deleted: true });
});
