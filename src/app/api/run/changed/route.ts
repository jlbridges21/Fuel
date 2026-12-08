import { z } from "zod";
import { RUN_ADJUST_SYSTEM } from "@/lib/ai/prompts";
import { AiUnavailableError, loadSettings, runStructured } from "@/lib/ai/run";
import { runAdjustSchema } from "@/lib/ai/schemas";
import { check, handler, HttpError, isoDate, ok, parseJson, requireRunUser } from "@/lib/api";
import { addDaysIso, todayIn } from "@/lib/dates";
import { ADAPT_VERSION, notFeelingChanges, pauseChanges, vacationChanges, type Change } from "@/lib/run/adapt";
import { applyChanges, checkRunAiQuota, currentPlan, evaluatePlan, getRunner, loadWorkouts, syncNutrition } from "@/lib/run/server";

const URGENT = "If you have chest pain, fainting, severe or unexplained shortness of breath, or you can't bear weight, stop exercising and seek urgent medical care.";

const schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("vacation"), start: isoDate, end: isoDate, mode: z.enum(["none", "easy", "easy_long", "reduced", "full"]), maxMin: z.number().int().min(10).max(300).nullable().optional(), preview: z.boolean().optional() }),
  z.object({ kind: z.enum(["illness", "fatigue", "pain"]), days: z.number().int().min(1).max(21), level: z.enum(["reduced", "easy_long", "short_easy", "no_running"]), returnSpeed: z.enum(["slow", "balanced", "quick"]).default("balanced"), preview: z.boolean().optional(), notes: z.string().max(500).nullable().optional() }),
  z.object({ kind: z.literal("injury"), until: isoDate.nullable().optional(), cleared: z.boolean().optional(), notes: z.string().max(500).nullable().optional(), preview: z.boolean().optional() }),
  z.object({ kind: z.literal("break"), until: isoDate.nullable().optional(), preview: z.boolean().optional() }),
  z.object({ kind: z.literal("missed") }),
  z.object({ kind: z.literal("other"), text: z.string().trim().min(3).max(600) }),
]);

function summarize(changes: Change[]) {
  const cancelled = changes.filter((c) => c.fields.status === "cancelled").length;
  const suspended = changes.filter((c) => c.fields.suspended === true).length;
  const eased = changes.filter((c) => c.fields.planned_distance_km !== undefined).length;
  const before = changes.reduce((s, c) => s + (c.before.planned_distance_km ?? 0), 0);
  const after = changes.reduce((s, c) => s + (c.fields.status === "cancelled" ? 0 : (c.fields.planned_distance_km ?? c.before.planned_distance_km ?? 0)), 0);
  return { sessions: changes.length, cancelled, suspended, eased, kmBefore: Math.round(before * 10) / 10, kmAfter: Math.round(after * 10) / 10 };
}

/**
 * "Something changed": vacation, illness, fatigue, pain/injury, breaks.
 * Every option previews its effect first; applying records an undoable adjustment.
 */
export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireRunUser();
  const b = await parseJson(req, schema);
  const today = todayIn(profile.timezone);

  if (b.kind === "other") {
    const runner = await getRunner(supabase);
    const settings = await loadSettings();
    if (!runner?.ai_coaching) return ok({ suggestion: null, note: "Choose the option that fits best below." });
    try {
      await checkRunAiQuota(profile.id, settings.limits.runAiPerDay);
      const { data } = await runStructured({ feature: "run_adjust", userId: profile.id, system: RUN_ADJUST_SYSTEM, turns: [{ role: "user", content: `Today is ${today}.\n<USER_TEXT>\n${b.text}\n</USER_TEXT>` }], schema: runAdjustSchema, schemaName: "adjust_workflow" });
      return ok({ suggestion: { ...data, start_date: data.start_date && /^\d{4}-\d{2}-\d{2}$/.test(data.start_date) ? data.start_date : null, end_date: data.end_date && /^\d{4}-\d{2}-\d{2}$/.test(data.end_date) ? data.end_date : null }, urgent: data.urgent ? URGENT : null });
    } catch (e) {
      if (e instanceof AiUnavailableError || e instanceof HttpError) return ok({ suggestion: null, note: "Couldn't interpret that automatically — choose the option that fits best." });
      throw e;
    }
  }

  const plan = await currentPlan(supabase);
  if (!plan) throw new HttpError(404, "no_plan", "You don't have an active plan.");
  if (b.kind === "missed") {
    const r = await evaluatePlan(supabase, profile);
    return ok({ applied: r.applied, proposed: r.proposed });
  }

  const workouts = await loadWorkouts(supabase, plan.id, today, addDaysIso(today, 60));
  let changes: Change[] = [];
  let title = "";
  let reason = "";
  let guidance: string | null = null;
  if (b.kind === "vacation") {
    if (b.end < b.start) throw new HttpError(400, "dates", "End date is before the start date.");
    changes = vacationChanges(workouts, b.start < today ? today : b.start, b.end, b.mode, b.maxMin ?? null);
    title = `Vacation ${b.start} – ${b.end}`;
    reason = { none: "No running while away; your first sessions back are eased.", easy: "Easy running only while away.", easy_long: "Easy runs plus your long run while away.", reduced: "Lighter version of your normal schedule while away.", full: "Your normal schedule, within your time limit." }[b.mode];
  } else if (b.kind === "illness" || b.kind === "fatigue" || b.kind === "pain") {
    changes = notFeelingChanges(workouts, today, b.days, b.level, b.returnSpeed);
    title = b.kind === "illness" ? "Adjusted while unwell" : b.kind === "pain" ? "Adjusted for aches" : "Adjusted for fatigue";
    reason = b.kind === "illness" ? "Training is reduced while you recover, then rebuilds gradually. Don't train through fever, chest symptoms or significant illness." : b.kind === "pain" ? "Easier running while the area settles. If pain changes how you run or gets worse, stop and get it assessed." : "Extra recovery now usually pays off later.";
    guidance = b.kind === "illness" ? `Rest is part of training. A common guide: with symptoms only above the neck, gentle activity may be OK; with fever, aches or chest symptoms, rest. ${URGENT}` : b.kind === "pain" ? `Fuel Run can't diagnose pain. ${URGENT}` : null;
  } else if (b.kind === "injury" || b.kind === "break") {
    // injury or break → pause (sessions are kept but suspended)
    changes = pauseChanges(workouts, today, b.until ?? null);
    title = b.kind === "injury" ? "Plan paused for injury" : "Plan paused for a break";
    reason = b.kind === "injury" ? "Demanding training is paused. Please follow advice from a healthcare professional; when you're cleared, resume and Fuel Run will rebuild gradually rather than jumping back to your previous load." : "Your plan is paused. When you resume, the first days back are eased based on how long you were away.";
    guidance = b.kind === "injury" ? `Fuel Run doesn't diagnose injuries or prescribe rehabilitation. ${URGENT}` : null;
  }

  const summary = summarize(changes);
  if ("preview" in b && b.preview) return ok({ preview: summary, title, reason, guidance });
  if ((b.kind === "pain" || b.kind === "illness") && b.notes) await supabase.from("runner_profiles").update({ health_notes: { ...(await getRunner(supabase))?.health_notes, notes: b.notes } }).eq("user_id", profile.id);
  if (changes.length) await applyChanges(supabase, plan.id, changes, { trigger: b.kind, classification: "major", status: "applied", title: title.slice(0, 160), reason, effect: `${summary.sessions} sessions changed (${summary.kmBefore} → ${summary.kmAfter} km).`, rule: `changed_${b.kind}`, algorithm_version: ADAPT_VERSION });
  if (b.kind === "injury" || b.kind === "break") {
    check(await supabase.from("training_pauses").insert({ user_id: profile.id, plan_id: plan.id, reason: b.kind === "injury" ? "injury" : "break", start_date: today, end_date: b.until ?? null, details: b.kind === "injury" ? { cleared: b.cleared ?? false, notes: b.notes ?? null } : {} }));
    check(await supabase.from("training_plans").update({ status: "paused", paused_at: new Date().toISOString() }).eq("id", plan.id));
  }
  await syncNutrition(supabase, profile, plan.id).catch(() => undefined);
  return ok({ applied: summary, title, reason, guidance });
});
