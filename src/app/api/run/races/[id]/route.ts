import { differenceInCalendarDays, parseISO } from "date-fns";
import { z } from "zod";
import { RUN_RACE_SYSTEM } from "@/lib/ai/prompts";
import { AiUnavailableError, loadSettings, runStructured } from "@/lib/ai/run";
import { runTextSchema } from "@/lib/ai/schemas";
import { bodyWeightForEstimates } from "@/lib/activity/server";
import { check, handler, HttpError, isoDate, ok, parseJson, requireRunUser, uuid } from "@/lib/api";
import { addDaysIso, todayIn } from "@/lib/dates";
import { ADAPT_VERSION } from "@/lib/run/adapt";
import { distanceLabel } from "@/lib/run/catalog";
import { predictFor, predictionContext } from "@/lib/run/predict-server";
import { CHECKLIST_DEFAULTS, fuelingGuidance, pacingPlan, raceDayTimeline, recoveryDays, STRATEGY_INFO, type PacingStrategy } from "@/lib/run/race";
import { proposePaceUpdate } from "@/lib/run/results";
import { applyChanges, checkRunAiQuota, currentPlan, getRunner, loadWorkouts, syncNutrition } from "@/lib/run/server";

type Ctx = { params: Promise<{ id: string }> };
async function idOf(ctx: Ctx) {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid id.");
  return id;
}

/** Race preparation: countdown, estimate, pacing table, fueling, checklist, timeline and taper. */
export const GET = handler(async (_req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { profile, supabase } = await requireRunUser();
  const race = check(await supabase.from("races").select("*").eq("id", id).maybeSingle()) as Record<string, unknown> | null;
  if (!race) throw new HttpError(404, "not_found", "Race not found.");
  const today = todayIn(profile.timezone);
  const km = Number(race.distance_km);
  const runner = await getRunner(supabase);
  const pctx = await predictionContext(supabase, runner, today);
  const prediction = predictFor(pctx, km, race.terrain as string | null, race.elevation_gain_m as number | null);
  const target = race.target_time_s ? Number(race.target_time_s) : prediction && "time" in prediction ? prediction.time : null;
  const strategy = ((race.pacing as { strategy?: PacingStrategy })?.strategy ?? (race.terrain === "trail" || Number(race.elevation_gain_m ?? 0) > km * 15 ? "effort" : km >= 21 ? "conservative" : "even")) as PacingStrategy;
  const units = profile.units === "imperial" ? "mi" : "km";
  let checklist = check(await supabase.from("race_checklist_items").select("*").eq("race_id", id).order("position")) as Array<Record<string, unknown>>;
  if (!checklist.length && race.status === "upcoming") {
    let pos = 0;
    const rows = CHECKLIST_DEFAULTS.flatMap((c) => c.items.map((label) => ({ user_id: profile.id, race_id: id, category: c.category, label, position: pos++ })));
    checklist = check(await supabase.from("race_checklist_items").insert(rows).select("*")) as Array<Record<string, unknown>>;
  }
  const bw = await bodyWeightForEstimates(supabase);
  const plan = await currentPlan(supabase);
  const taper = plan && race.plan_id === plan.id ? await loadWorkouts(supabase, plan.id, addDaysIso(String(race.race_date), -13), String(race.race_date)) : [];
  return ok({
    today,
    race: { ...race, label: distanceLabel(km, race.distance_key as string | null), daysUntil: differenceInCalendarDays(parseISO(String(race.race_date)), parseISO(today)) },
    prediction,
    fitness: { index: pctx.index, confidence: pctx.confidence },
    target,
    strategy,
    strategies: STRATEGY_INFO,
    splits: target ? pacingPlan(km, target, strategy, units) : [],
    fueling: fuelingGuidance(target ? target / 60 : km * 6.5, bw.kg),
    timeline: raceDayTimeline(target ? target / 60 : km * 6.5),
    checklist,
    taper: taper.filter((w) => w.status !== "cancelled"),
    recoveryDays: recoveryDays(km, race.race_effort as "race" | "controlled" | "training"),
    briefing: (race.pacing as { briefing?: string })?.briefing ?? null,
  });
});

const patchSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  race_date: isoDate.optional(),
  target_time_s: z.number().positive().max(400000).nullable().optional(),
  terrain: z.enum(["road", "trail", "track", "mixed", "treadmill"]).nullable().optional(),
  elevation_gain_m: z.number().min(0).max(20000).nullable().optional(),
  location: z.string().max(120).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  priority: z.enum(["A", "B", "C"]).optional(),
  race_effort: z.enum(["race", "controlled", "training"]).optional(),
  strategy: z.enum(["even", "conservative", "negative", "effort"]).optional(),
  fueling_notes: z.string().max(1000).nullable().optional(),
  result: z.object({ status: z.enum(["completed", "dns", "dnf"]), time_s: z.number().positive().max(400000).nullable().optional(), feedback: z.object({ rating: z.number().int().min(1).max(5).nullable().optional(), notes: z.string().max(1000).nullable().optional() }).optional() }).optional(),
});

export const PATCH = handler(async (req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { profile, supabase } = await requireRunUser();
  const b = await parseJson(req, patchSchema);
  const race = check(await supabase.from("races").select("*").eq("id", id).maybeSingle()) as Record<string, unknown> | null;
  if (!race) throw new HttpError(404, "not_found", "Race not found.");
  const upd: Record<string, unknown> = {};
  for (const k of ["name", "target_time_s", "terrain", "elevation_gain_m", "location", "notes", "priority", "race_effort"] as const) if (b[k] !== undefined) upd[k] = b[k];
  if (b.strategy) upd.pacing = { ...((race.pacing as object) ?? {}), strategy: b.strategy };
  if (b.fueling_notes !== undefined) upd.fueling = { ...((race.fueling as object) ?? {}), notes: b.fueling_notes };
  const plan = await currentPlan(supabase);
  let replanNeeded = false;
  if (b.race_date && b.race_date !== race.race_date) {
    if (plan && plan.race_id === id) replanNeeded = true; // the A race moved: the plan should be rebuilt (with the user's OK)
    else upd.race_date = b.race_date;
  }
  if (b.result) {
    upd.status = b.result.status;
    upd.result_time_s = b.result.time_s ?? null;
    upd.feedback = b.result.feedback ?? {};
    if (b.result.status === "completed" && b.result.time_s && Number(race.distance_km) >= 1.5) {
      const { data: existing } = await supabase.from("runner_benchmarks").select("id").eq("performed_on", String(race.race_date)).eq("effort", "race").maybeSingle();
      if (!existing) await supabase.from("runner_benchmarks").insert({ user_id: profile.id, distance_km: race.distance_km, duration_s: b.result.time_s, performed_on: race.race_date, effort: "race", label: race.name, source: "race" });
    }
  }
  const updated = Object.keys(upd).length ? check(await supabase.from("races").update(upd).eq("id", id).select("*").single()) : race;
  if (b.result?.status === "completed" && b.result.time_s) await proposePaceUpdate(supabase, profile, `Race result: ${race.name}`).catch(() => undefined);
  return ok({ race: updated, replanNeeded });
});

/** Delete a race; its race-day session (if any) is removed from the plan as an undoable adjustment. */
export const DELETE = handler(async (_req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { profile, supabase } = await requireRunUser();
  const plan = await currentPlan(supabase);
  if (plan) {
    const { data: ws } = await supabase.from("scheduled_workouts").select("id, revision, status").eq("race_id", id).eq("plan_id", plan.id).eq("status", "scheduled");
    if (ws?.length) await applyChanges(supabase, plan.id, ws.map((w) => ({ id: w.id, expected_revision: w.revision, before: { status: "scheduled" }, fields: { status: "cancelled" } })), { trigger: "race_removed", classification: "minor", status: "applied", title: "Race removed from plan", reason: "You deleted this race.", rule: "race_removed", algorithm_version: ADAPT_VERSION });
    if (plan.race_id === id) check(await supabase.from("training_plans").update({ race_id: null }).eq("id", plan.id));
    await syncNutrition(supabase, profile, plan.id).catch(() => undefined);
  }
  check(await supabase.from("races").delete().eq("id", id));
  return ok({ deleted: true });
});

/** Optional AI race briefing (cached on the race; regenerated only on request). */
export const POST = handler(async (req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { profile, supabase } = await requireRunUser();
  const b = await parseJson(req, z.object({ action: z.literal("briefing"), refresh: z.boolean().optional() }));
  const race = check(await supabase.from("races").select("*").eq("id", id).maybeSingle()) as Record<string, unknown> | null;
  if (!race) throw new HttpError(404, "not_found", "Race not found.");
  const cached = (race.pacing as { briefing?: string })?.briefing;
  if (cached && !b.refresh) return ok({ briefing: cached });
  const runner = await getRunner(supabase);
  if (!runner?.ai_coaching) throw new HttpError(403, "ai_off", "AI coaching is turned off in your Fuel Run settings.");
  const settings = await loadSettings();
  await checkRunAiQuota(profile.id, settings.limits.runAiPerDay);
  const today = todayIn(profile.timezone);
  const km = Number(race.distance_km);
  const pctx = await predictionContext(supabase, runner, today);
  const prediction = predictFor(pctx, km, race.terrain as string | null, race.elevation_gain_m as number | null);
  const target = race.target_time_s ? Number(race.target_time_s) : prediction && "time" in prediction ? prediction.time : null;
  const strategy = ((race.pacing as { strategy?: PacingStrategy })?.strategy ?? "even") as PacingStrategy;
  const bw = await bodyWeightForEstimates(supabase);
  const data = { race: { name: race.name, distance: distanceLabel(km, race.distance_key as string | null), date: race.race_date, terrain: race.terrain, elevation_gain_m: race.elevation_gain_m }, units: profile.units, target_time_s: target, strategy, splits: target ? pacingPlan(km, target, strategy, profile.units === "imperial" ? "mi" : "km").slice(0, 30).map((s) => ({ label: s.label, pace_s_per_km: s.pace, cumulative_s: s.cumulativeS })) : [], fueling: fuelingGuidance(target ? target / 60 : km * 6.5, bw.kg) };
  try {
    const { data: out } = await runStructured({ feature: "run_race", userId: profile.id, system: RUN_RACE_SYSTEM, turns: [{ role: "user", content: `<DATA>\n${JSON.stringify(data)}\n</DATA>\nWrite my race briefing.` }], schema: runTextSchema, schemaName: "race_briefing" });
    check(await supabase.from("races").update({ pacing: { ...((race.pacing as object) ?? {}), briefing: out.text } }).eq("id", id));
    return ok({ briefing: out.text });
  } catch (e) {
    if (e instanceof AiUnavailableError) throw new HttpError(503, `ai_${e.reason}`, e.message);
    throw e;
  }
});
