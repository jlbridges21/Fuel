import { z } from "zod";
import { check, handler, HttpError, isoDate, ok, parseJson, requireRunUser, uuid } from "@/lib/api";
import { addDaysIso, todayIn } from "@/lib/dates";
import { ADAPT_VERSION, easyFields, scaledFields, type Change, type Fields } from "@/lib/run/adapt";
import { validateSchedule } from "@/lib/run/validate";
import { applyChanges, currentPlan, getRunner, loadWorkouts, normWorkout, syncNutrition, WORKOUT_COLS, type WorkoutRow } from "@/lib/run/server";
import type { Ability } from "@/lib/run/workouts";

type Ctx = { params: Promise<{ id: string }> };
async function idOf(ctx: Ctx) {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid id.");
  return id;
}

export const GET = handler(async (_req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { supabase } = await requireRunUser();
  const raw = check(await supabase.from("scheduled_workouts").select(WORKOUT_COLS).eq("id", id).maybeSingle());
  if (!raw) throw new HttpError(404, "not_found", "Workout not found.");
  const w = normWorkout(raw);
  const [plan, result, history, race, strength] = await Promise.all([
    supabase.from("training_plans").select("id, title, status, current_version, start_date, end_date").eq("id", w.plan_id).maybeSingle().then((r) => r.data),
    supabase.from("workout_results").select("*, workout_splits(*), workout_feedback(*)").eq("workout_id", id).maybeSingle().then((r) => r.data),
    supabase.from("scheduled_workouts").select("id, scheduled_date, title, status, planned_distance_km, workout_results(distance_km, moving_s, avg_pace_s_per_km, avg_hr)").eq("type", w.type).neq("id", id).in("status", ["completed", "partial"]).order("scheduled_date", { ascending: false }).limit(5).then((r) => r.data ?? []),
    w.race_id ? supabase.from("races").select("*").eq("id", w.race_id).maybeSingle().then((r) => r.data) : Promise.resolve(null),
    w.kind === "strength" ? supabase.from("strength_logs").select("*").eq("workout_id", id).order("exercise_key").order("set_index").then((r) => r.data ?? []) : Promise.resolve([]),
  ]);
  return ok({ workout: w, plan, result, history, race, strengthLogs: strength });
});

const patchSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("move"), to_date: isoDate, swap: z.boolean().optional() }),
  z.object({ action: z.literal("swap"), with_id: z.string().uuid() }),
  z.object({ action: z.literal("skip"), reason: z.string().max(200).nullable().optional() }),
  z.object({ action: z.literal("modify"), factor: z.number().min(0.4).max(1.2).optional(), convert: z.enum(["easy", "recovery"]).optional() }),
  z.object({ action: z.literal("restore") }),
  z.object({ action: z.literal("unskip") }),
  z.object({ action: z.literal("notes"), notes: z.string().max(500).nullable() }),
]);

function ch(w: WorkoutRow, fields: Fields): Change {
  const before: Record<string, unknown> = {};
  for (const k of Object.keys(fields)) before[k] = (w as unknown as Record<string, unknown>)[k] ?? null;
  return { id: w.id, expected_revision: w.revision, before: before as Fields, fields };
}

/**
 * Reschedule, swap, skip or modify a workout. Every change is validated for
 * recovery spacing, race-week safety and conflicts, versioned and undoable.
 */
export const PATCH = handler(async (req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { profile, supabase } = await requireRunUser();
  const b = await parseJson(req, patchSchema);
  const plan = await currentPlan(supabase);
  const raw = check(await supabase.from("scheduled_workouts").select(WORKOUT_COLS).eq("id", id).maybeSingle());
  if (!raw) throw new HttpError(404, "not_found", "Workout not found.");
  const w = normWorkout(raw);
  if (!plan || w.plan_id !== plan.id) throw new HttpError(409, "inactive_plan", "This workout isn't part of your active plan.");
  if (["completed", "partial"].includes(w.status) && b.action !== "notes") throw new HttpError(409, "completed", "Completed workouts can't be changed — your history stays as it happened.");
  const today = todayIn(profile.timezone);
  const runner = await getRunner(supabase);

  let changes: Change[] = [];
  let title = "";
  let reason = "";
  if (b.action === "notes") {
    check(await supabase.from("scheduled_workouts").update({ notes: b.notes }).eq("id", id));
    return ok({ saved: true });
  }
  if (b.action === "move" || b.action === "swap") {
    let target: WorkoutRow | null = null;
    let to: string;
    if (b.action === "swap") {
      const t = check(await supabase.from("scheduled_workouts").select(WORKOUT_COLS).eq("id", b.with_id).maybeSingle());
      if (!t) throw new HttpError(404, "not_found", "Workout to swap with not found.");
      target = normWorkout(t);
      if (target.plan_id !== plan.id || ["completed", "partial"].includes(target.status)) throw new HttpError(409, "invalid_swap", "That workout can't be swapped.");
      to = target.scheduled_date;
    } else to = b.to_date;
    if (to < today) throw new HttpError(400, "past", "Workouts can only be moved to today or later.");
    if (to > plan.end_date) throw new HttpError(400, "after_plan", "That's after your plan ends.");
    const window = await loadWorkouts(supabase, plan.id, addDaysIso(to < w.scheduled_date ? to : w.scheduled_date, -10), addDaysIso(to > w.scheduled_date ? to : w.scheduled_date, 10));
    if (b.action === "move" && !target) {
      const occupant = window.find((x) => x.id !== w.id && x.scheduled_date === to && x.status === "scheduled" && (x.kind === "run" || x.kind === "race") && (w.kind === "run" || w.kind === "race"));
      if (occupant && !b.swap) throw new HttpError(409, "occupied", `${occupant.title} is already on that day. Swap them instead?`);
      if (occupant) target = occupant;
    }
    const trial = window.filter((x) => x.status === "scheduled" || x.id === w.id).map((x) => (x.id === w.id ? { ...x, scheduled_date: to } : target && x.id === target.id ? { ...x, scheduled_date: w.scheduled_date } : x));
    const issues = validateSchedule(trial, { ability: (runner?.ability ?? "recreational") as Ability, raceDate: plan.race_id ? plan.end_date : null }).filter((i) => i.severity === "error");
    if (issues.length) {
      // Suggest the nearest valid day within ±3 days.
      let alt: string | null = null;
      for (let k = 1; k <= 3 && !alt; k++) {
        for (const d of [addDaysIso(to, k), addDaysIso(to, -k)]) {
          if (d < today || d > plan.end_date || window.some((x) => x.id !== w.id && x.scheduled_date === d && x.status === "scheduled" && (x.kind === "run" || x.kind === "race"))) continue;
          const t2 = window.filter((x) => x.status === "scheduled" || x.id === w.id).map((x) => (x.id === w.id ? { ...x, scheduled_date: d } : x));
          if (!validateSchedule(t2, { ability: (runner?.ability ?? "recreational") as Ability, raceDate: plan.race_id ? plan.end_date : null }).some((i) => i.severity === "error")) {
            alt = d;
            break;
          }
        }
      }
      return Response.json({ error: issues[0].message, code: "conflict", issues, alternative: alt }, { status: 409 });
    }
    changes = [ch(w, { scheduled_date: to, moved_from: w.moved_from ?? w.scheduled_date })];
    if (target) changes.push(ch(target, { scheduled_date: w.scheduled_date, moved_from: target.moved_from ?? target.scheduled_date }));
    title = target ? `Swapped ${w.title} and ${target.title}` : `Moved ${w.title} to ${to}`;
    reason = "You rescheduled this session. Fuel Run checked recovery spacing around your other hard days.";
  } else if (b.action === "skip") {
    changes = [ch(w, { status: "skipped", notes: b.reason ?? w.notes })];
    title = `Skipped ${w.title}`;
    reason = "Skipped by you. Fuel Run won't try to make up the distance elsewhere.";
  } else if (b.action === "unskip") {
    if (w.status !== "skipped" && w.status !== "missed") throw new HttpError(409, "not_skipped", "This workout isn't skipped.");
    changes = [ch(w, { status: "scheduled" })];
    title = `Restored ${w.title}`;
    reason = "You restored a skipped session.";
  } else if (b.action === "restore") {
    changes = [ch(w, { suspended: false })];
    title = `Restored ${w.title}`;
    reason = "You restored a paused session. If pain returns, stop and rest.";
  } else {
    if (w.kind !== "run") throw new HttpError(400, "not_run", "Only runs can be modified this way.");
    const fields = b.convert ? easyFields(w, Math.max(2.5, (w.planned_distance_km ?? 5) * (b.factor ?? 0.8)), b.convert) : scaledFields(w, b.factor ?? 0.8);
    changes = [ch(w, fields)];
    title = b.convert ? `${w.title} changed to an ${b.convert} run` : `${w.title} adjusted to ${Math.round((b.factor ?? 0.8) * 100)}%`;
    reason = "Modified by you.";
  }
  await applyChanges(supabase, plan.id, changes, { trigger: "manual", trigger_ref: id, classification: "minor", status: "applied", title: title.slice(0, 160), reason, rule: `manual_${b.action}`, algorithm_version: ADAPT_VERSION });
  await syncNutrition(supabase, profile, plan.id).catch(() => undefined);
  return ok({ updated: true });
});
