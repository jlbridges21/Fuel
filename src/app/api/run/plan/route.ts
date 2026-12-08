import { differenceInCalendarDays, parseISO } from "date-fns";
import { z } from "zod";
import { RUN_PLAN_SYSTEM } from "@/lib/ai/prompts";
import { AiUnavailableError, loadSettings, runStructured } from "@/lib/ai/run";
import { runTextSchema } from "@/lib/ai/schemas";
import { check, handler, HttpError, isoDate, ok, parseJson, parseQuery, requireRunUser } from "@/lib/api";
import { addDaysIso, todayIn, weekStartOf } from "@/lib/dates";
import { ADAPT_VERSION, pauseChanges, resumeChanges } from "@/lib/run/adapt";
import { recentRunningFromFuel } from "@/lib/run/context";
import { generatePlan, PlanError, type RaceInput } from "@/lib/run/plan";
import { onboardingSchema } from "@/lib/run/profile";
import { ageOf, applyChanges, checkRunAiQuota, currentPlan, getRunner, loadWorkouts, planInputFromOnboarding, savePlan, syncNutrition } from "@/lib/run/server";
import type { Ability } from "@/lib/run/workouts";

export const maxDuration = 30;

/** Plan overview: all weeks (light) + workouts within a bounded date window. */
export const GET = handler(async (req: Request) => {
  const { profile, supabase } = await requireRunUser();
  const q = parseQuery(req.url, z.object({ from: isoDate.optional(), to: isoDate.optional(), plan: z.string().uuid().optional() }));
  const today = todayIn(profile.timezone);
  const plan = q.plan ? check(await supabase.from("training_plans").select("*").eq("id", q.plan).maybeSingle()) : await currentPlan(supabase);
  const history = check(await supabase.from("training_plans").select("id, title, goal_type, status, start_date, end_date, created_at").order("created_at", { ascending: false }).limit(20));
  if (!plan) return ok({ plan: null, history });
  const from = q.from ?? addDaysIso(weekStartOf(today), -7);
  const to = q.to ?? addDaysIso(weekStartOf(today), 41);
  if (differenceInCalendarDays(parseISO(to), parseISO(from)) > 120) throw new HttpError(400, "range", "Date range too large.");
  const [weeks, workouts, races, results, race] = await Promise.all([
    supabase.from("training_weeks").select("id, week_number, start_date, phase, planned_km, target_km, is_cutback, focus").eq("plan_id", plan.id).order("week_number").then((r) => r.data ?? []),
    loadWorkouts(supabase, plan.id, from, to),
    supabase.from("races").select("id, name, race_date, distance_km, distance_key, priority, race_effort, target_time_s, status").gte("race_date", plan.start_date).order("race_date").then((r) => r.data ?? []),
    supabase.from("workout_results").select("workout_id, local_date, distance_km, activity_type").gte("local_date", plan.start_date).lte("local_date", plan.end_date).then((r) => r.data ?? []),
    plan.race_id ? supabase.from("races").select("*").eq("id", plan.race_id).maybeSingle().then((r) => r.data) : Promise.resolve(null),
  ]);
  // Completed km per week from actual results (history), planned from the current plan.
  const completedByWeek: Record<string, number> = {};
  for (const r of results) if (r.activity_type === "running") completedByWeek[weekStartOf(r.local_date)] = (completedByWeek[weekStartOf(r.local_date)] ?? 0) + Number(r.distance_km ?? 0);
  const doneIds = new Set(results.map((r) => r.workout_id).filter(Boolean));
  return ok({
    today,
    plan,
    race,
    weeks: weeks.map((w) => ({ ...w, planned_km: Number(w.planned_km), completed_km: Math.round((completedByWeek[w.start_date] ?? 0) * 10) / 10 })),
    workouts: workouts.map((w) => ({ ...w, has_result: doneIds.has(w.id) })),
    races,
    history,
    range: { from, to },
  });
});

const postSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pause"), reason: z.enum(["injury", "pain", "illness", "fatigue", "vacation", "break", "schedule", "other"]).default("break"), until: isoDate.nullable().optional(), notes: z.string().max(500).nullable().optional() }),
  z.object({ action: z.literal("resume") }),
  z.object({ action: z.literal("archive") }),
  z.object({ action: z.literal("delete"), confirm: z.literal("DELETE") }),
  z.object({ action: z.literal("regenerate"), reason: z.string().max(200).default("Plan rebuilt from your updated settings"), race_date: isoDate.optional() }),
  z.object({ action: z.literal("restore_previous") }),
  z.object({ action: z.literal("explain"), refresh: z.boolean().optional() }),
]);

export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireRunUser();
  const b = await parseJson(req, postSchema);
  const today = todayIn(profile.timezone);
  const plan = await currentPlan(supabase);

  if (b.action === "restore_previous") {
    // Undo a rebuild: reactivate the most recently archived plan (within 48 h).
    const { data: prev } = await supabase.from("training_plans").select("*").eq("status", "archived").order("archived_at", { ascending: false }).limit(1).maybeSingle();
    if (!prev || !prev.archived_at || Date.now() - Date.parse(prev.archived_at) > 48 * 3_600_000 || prev.end_date < today) throw new HttpError(409, "no_previous", "There's no recent plan to restore.");
    if (plan) {
      check(await supabase.from("scheduled_workouts").update({ status: "cancelled" }).eq("plan_id", plan.id).eq("status", "scheduled").gte("scheduled_date", today));
      check(await supabase.from("training_plans").update({ status: "archived", archived_at: new Date().toISOString() }).eq("id", plan.id));
    }
    check(await supabase.from("training_plans").update({ status: "active", archived_at: null }).eq("id", prev.id));
    check(await supabase.from("scheduled_workouts").update({ status: "scheduled" }).eq("plan_id", prev.id).eq("status", "cancelled").gte("scheduled_date", today).gte("updated_at", new Date(Date.parse(prev.archived_at) - 120_000).toISOString()));
    await syncNutrition(supabase, profile, prev.id).catch(() => undefined);
    return ok({ restored: prev.id });
  }

  if (!plan) throw new HttpError(404, "no_plan", "You don't have an active training plan.");

  if (b.action === "explain") {
    if (plan.explanation && !b.refresh) return ok({ explanation: plan.explanation, ai: plan.explanation_ai });
    const s = plan.summary;
    const fallback = `This ${s.phases.length > 1 ? `${s.phases.map((p) => p.phase).join(" → ")} ` : ""}plan runs ${s.runsPerWeek} days a week, building from about ${Math.round(s.startKm)} km to a peak of ${Math.round(s.peakKm)} km with long runs up to ${Math.round(s.peakLongKm)} km. Most running stays easy; ${s.qualityPerWeek ? `${s.qualityPerWeek} focused quality session${s.qualityPerWeek > 1 ? "s" : ""} most weeks` : "faster running is limited to light strides and fartlek"}, with lighter recovery weeks built in.`;
    const runner = await getRunner(supabase);
    const settings = await loadSettings();
    if (!runner?.ai_coaching) {
      check(await supabase.from("training_plans").update({ explanation: fallback, explanation_ai: false }).eq("id", plan.id));
      return ok({ explanation: fallback, ai: false });
    }
    try {
      await checkRunAiQuota(profile.id, settings.limits.runAiPerDay);
      const data = JSON.stringify({ title: plan.title, goal: plan.goal_type, start: plan.start_date, end: plan.end_date, ability: runner.ability, summary: s });
      const { data: out } = await runStructured({ feature: "run_plan", userId: profile.id, system: RUN_PLAN_SYSTEM, turns: [{ role: "user", content: `<DATA>\n${data}\n</DATA>\nExplain this plan.` }], schema: runTextSchema, schemaName: "plan_explanation" });
      check(await supabase.from("training_plans").update({ explanation: out.text, explanation_ai: true }).eq("id", plan.id));
      return ok({ explanation: out.text, ai: true });
    } catch (e) {
      if (e instanceof HttpError || e instanceof AiUnavailableError) return ok({ explanation: fallback, ai: false, note: e.message });
      throw e;
    }
  }

  if (b.action === "pause") {
    if (plan.status === "paused") throw new HttpError(409, "paused", "Your plan is already paused.");
    const ws = await loadWorkouts(supabase, plan.id, today);
    const changes = pauseChanges(ws, today, b.until ?? null);
    check(await supabase.from("training_pauses").insert({ user_id: profile.id, plan_id: plan.id, reason: b.reason, start_date: today, end_date: b.until ?? null, details: { notes: b.notes ?? null } }));
    if (changes.length) await applyChanges(supabase, plan.id, changes, { trigger: "pause", classification: "major", status: "applied", title: "Plan paused", reason: `Paused (${b.reason}). Upcoming sessions are kept but suspended until you resume.`, rule: "pause", algorithm_version: ADAPT_VERSION });
    check(await supabase.from("training_plans").update({ status: "paused", paused_at: new Date().toISOString() }).eq("id", plan.id));
    await syncNutrition(supabase, profile, plan.id).catch(() => undefined);
    return ok({ status: "paused" });
  }

  if (b.action === "resume") {
    const { data: pause } = await supabase.from("training_pauses").select("*").eq("status", "active").maybeSingle();
    const away = pause ? Math.max(0, differenceInCalendarDays(parseISO(today), parseISO(pause.start_date))) : 0;
    const ws = await loadWorkouts(supabase, plan.id, today);
    const changes = resumeChanges(ws, today, away);
    if (changes.length) await applyChanges(supabase, plan.id, changes, { trigger: "resume", classification: "major", status: "applied", title: "Plan resumed", reason: away >= 7 ? `Welcome back. After ${away} days away, the first ${away >= 21 ? "two weeks" : "week"} are eased so you can return gradually.` : "Welcome back — your plan continues.", rule: "resume", algorithm_version: ADAPT_VERSION });
    if (pause) check(await supabase.from("training_pauses").update({ status: "ended", ended_at: new Date().toISOString(), end_date: today < pause.start_date ? pause.start_date : today }).eq("id", pause.id));
    check(await supabase.from("training_plans").update({ status: "active", paused_at: null }).eq("id", plan.id));
    await syncNutrition(supabase, profile, plan.id).catch(() => undefined);
    return ok({ status: "active", eased: away >= 7 });
  }

  if (b.action === "archive" || b.action === "delete") {
    check(await supabase.from("scheduled_workouts").update({ status: "cancelled" }).eq("plan_id", plan.id).eq("status", "scheduled"));
    const { data: entries } = await supabase.from("scheduled_workouts").select("exercise_entry_id").eq("plan_id", plan.id).not("exercise_entry_id", "is", null);
    const ids = (entries ?? []).map((e) => e.exercise_entry_id as string);
    if (ids.length) await supabase.from("exercise_entries").update({ status: "cancelled" }).in("id", ids).eq("status", "planned");
    if (b.action === "delete") check(await supabase.from("training_plans").delete().eq("id", plan.id));
    else check(await supabase.from("training_plans").update({ status: "archived", archived_at: new Date().toISOString() }).eq("id", plan.id));
    return ok({ status: b.action === "delete" ? "deleted" : "archived" });
  }

  // regenerate: rebuild the future from current settings and recent training; history is kept in the archived plan.
  const runner = await getRunner(supabase);
  const parsed = onboardingSchema.safeParse(runner?.onboarding?.answers);
  if (!runner || !parsed.success) throw new HttpError(409, "no_answers", "Fuel Run needs your setup answers again — use Create new plan.");
  // Already trained today? The rebuilt plan starts tomorrow so today isn't scheduled twice.
  const { count: doneToday } = await supabase.from("workout_results").select("id", { count: "exact", head: true }).eq("local_date", today);
  const o = { ...parsed.data, availability: { ...parsed.data.availability, ...runner.availability }, preferences: { ...parsed.data.preferences, ...runner.preferences }, strength: { ...parsed.data.strength, ...runner.strength }, health: { ...parsed.data.health, ...runner.health_notes }, startDate: doneToday ? addDaysIso(today, 1) : today };
  const recent = await recentRunningFromFuel(supabase, today).catch(() => null);
  if (recent) o.baseline = { ...o.baseline, weeklyKm: recent.weeklyKm, runsPerWeek: Math.max(1, Math.round(recent.runsPerWeek)), longestKm: recent.longestKm };
  const { data: health } = await supabase.from("user_health_profiles").select("birth_date").maybeSingle();
  let race: RaceInput | null = null;
  if (plan.race_id) {
    const { data: r } = await supabase.from("races").select("*").eq("id", plan.race_id).maybeSingle();
    if (r) {
      if (b.race_date) check(await supabase.from("races").update({ race_date: b.race_date }).eq("id", r.id));
      race = { id: r.id, name: r.name, date: b.race_date ?? r.race_date, distanceKm: Number(r.distance_km), distanceKey: r.distance_key, targetTimeS: r.target_time_s ? Number(r.target_time_s) : null, terrain: r.terrain };
    }
  }
  const { data: sec } = await supabase.from("races").select("*").neq("priority", "A").eq("status", "upcoming").gte("race_date", today);
  const secondary = (sec ?? []).filter((r) => r.id !== plan.race_id).map((r) => ({ id: r.id, name: r.name, date: r.race_date, distanceKm: Number(r.distance_km), priority: r.priority, effort: r.race_effort }));
  try {
    const draft = generatePlan(planInputFromOnboarding(o, (runner.ability ?? "recreational") as Ability, Boolean(runner.assessment?.returning), runner.fitness?.index ?? null, o.startDate, ageOf(health?.birth_date, today), race, secondary));
    const planId = await savePlan(supabase, profile, draft, race?.id ?? null, { onboarding: o, ability: runner.ability, fitnessIndex: runner.fitness?.index ?? null, generatedOn: today, rebuiltFrom: plan.id, reason: b.reason });
    check(await supabase.from("runner_profiles").update({ onboarding: { ...runner.onboarding, answers: o } }).eq("user_id", profile.id));
    return ok({ plan_id: planId, previous: plan.id, notes: draft.summary.notes });
  } catch (e) {
    if (e instanceof PlanError) return Response.json({ error: e.message, code: `plan_${e.code}`, detail: e.detail ?? null }, { status: 422 });
    throw e;
  }
});
