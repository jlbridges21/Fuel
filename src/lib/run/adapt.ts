/**
 * Adaptive training engine (deterministic, versioned). Evaluates recent results,
 * feedback and the upcoming schedule and proposes TARGETED changes — it never
 * regenerates the whole plan after a workout.
 *
 * Classification:
 *  - minor  : small, local changes (one workout eased or moved within the week,
 *             modest pace nudges). Applied automatically when the user allows it.
 *  - major  : weekly volume, pace prescriptions, frequency, long-run progression,
 *             restarting after a break. Always needs the user's approval.
 *  - safety : pain/serious symptoms. Demanding sessions are suspended at once,
 *             pending the user's review; nothing hard is recommended meanwhile.
 * Every change carries a before/after snapshot so it can be undone.
 */
import { differenceInCalendarDays, parseISO } from "date-fns";
import { pacesFromIndex, type PaceBias } from "./performance";
import { computeTotals, isHardType, scaleStructure, type Segment, type Targets } from "./workout-model";
import { easy as easyWorkout, recovery as recoveryWorkout } from "./workouts";
import { validateSchedule, isDemanding } from "./validate";
import type { Ability } from "./workouts";

export const ADAPT_VERSION = "adapt-1";

export interface PlanWorkout {
  id: string;
  scheduled_date: string;
  kind: string;
  type: string;
  title: string;
  phase?: string | null;
  planned_distance_km: number | null;
  distance_estimated_km?: number;
  planned_duration_min: number | null;
  difficulty: number | null;
  is_key: boolean;
  purpose?: string | null;
  structure: Segment[];
  targets: Targets | Record<string, never>;
  status: string;
  suspended: boolean;
  revision: number;
}

export interface ResultWithFeedback {
  id: string;
  workout_id: string | null;
  local_date: string;
  activity_type: string;
  completion: string;
  distance_km: number | null;
  moving_s: number | null;
  workout_type?: string | null;
  feedback?: { rpe: number | null; difficulty: number | null; fatigue: string | null; pain: string | null; energy?: string | null; context?: string[] } | null;
}

export type Fields = Partial<Pick<PlanWorkout, "scheduled_date" | "type" | "title" | "planned_distance_km" | "distance_estimated_km" | "planned_duration_min" | "difficulty" | "is_key" | "purpose" | "structure" | "targets" | "status" | "suspended">> & { moved_from?: string | null; notes?: string | null };

export interface Change {
  op?: "update" | "insert";
  id: string;
  expected_revision: number;
  before: Fields;
  fields: Fields;
}

export interface Proposal {
  rule: string;
  trigger: string;
  trigger_ref?: string | null;
  classification: "minor" | "major" | "safety";
  title: string;
  reason: string;
  effect: string;
  changes: Change[];
  dedupe_key: string;
  /** e.g. a new fitness index for pace updates */
  meta?: Record<string, unknown>;
}

export interface EvalContext {
  today: string;
  ability: Ability;
  workouts: PlanWorkout[]; // recent past + upcoming (≥ 14 days ahead)
  results: ResultWithFeedback[]; // last ~28 days, newest first or any order
  raceDate: string | null;
  paused: boolean;
  fitnessIndex: number | null;
  paceBias: PaceBias;
}

const dd = (a: string, b: string) => differenceInCalendarDays(parseISO(b), parseISO(a));
const r2 = (v: number) => Math.round(v * 100) / 100;

export function snapshot(w: PlanWorkout, keys: Array<keyof Fields>): Fields {
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = (w as unknown as Record<string, unknown>)[k] ?? null;
  return out as Fields;
}

function change(w: PlanWorkout, fields: Fields): Change {
  return { id: w.id, expected_revision: w.revision, before: snapshot(w, Object.keys(fields) as Array<keyof Fields>), fields };
}

const zonesOf = (w: Pick<PlanWorkout, "targets">) => ("zones" in w.targets ? w.targets.zones : {});

/** Scale a run (keeps its type/intent; fewer reps rather than shorter reps). */
export function scaledFields(w: PlanWorkout, factor: number): Fields {
  const structure = scaleStructure(w.structure, factor);
  const t = computeTotals(structure, zonesOf(w));
  return { structure, planned_distance_km: t.distanceKm, distance_estimated_km: t.estimatedKm, planned_duration_min: t.durationMin };
}

/** Replace a session with an easy (or recovery) run of a given distance. */
export function easyFields(w: PlanWorkout, km: number, kind: "easy" | "recovery" = "easy"): Fields {
  const b = kind === "recovery" ? recoveryWorkout(km) : easyWorkout(km);
  const t = computeTotals(b.structure, zonesOf(w));
  return { type: b.type, title: b.title, structure: b.structure, planned_distance_km: t.distanceKm, distance_estimated_km: t.estimatedKm, planned_duration_min: t.durationMin, difficulty: b.difficulty, is_key: false, purpose: "Adjusted to an easy run so you can recover." };
}

export function retargetFields(w: PlanWorkout, index: number, bias: PaceBias): Fields {
  const old = zonesOf(w);
  const zones = { ...pacesFromIndex(index, bias), ...(old.race ? { race: old.race } : {}) };
  const targets: Targets = { zones, basis: "performance", effortLed: false };
  const t = computeTotals(w.structure, zones);
  return { targets, planned_distance_km: t.distanceKm, distance_estimated_km: t.estimatedKm, planned_duration_min: t.durationMin };
}

const upcoming = (ctx: EvalContext, days: number) => ctx.workouts.filter((w) => w.status === "scheduled" && w.scheduled_date >= ctx.today && dd(ctx.today, w.scheduled_date) < days).sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date));
const runResults = (ctx: EvalContext) => ctx.results.filter((r) => r.activity_type === "running").sort((a, b) => b.local_date.localeCompare(a.local_date));

// ---------------------------------------------------------------------------------------- rules

/** Pain that stopped a workout: suspend demanding sessions for 7 days (safety). */
function rulePain(ctx: EvalContext): Proposal | null {
  const recent = runResults(ctx).find((r) => dd(r.local_date, ctx.today) <= 3 && (r.feedback?.pain === "stopped" || r.feedback?.pain === "affecting"));
  if (!recent) return null;
  const severe = recent.feedback!.pain === "stopped";
  const horizon = severe ? 7 : 3;
  const targets = upcoming(ctx, horizon).filter((w) => isDemanding(w) && w.kind !== "race" && !w.suspended);
  if (!targets.length) return null;
  return {
    rule: severe ? "pain_stopped" : "pain_affecting",
    trigger: "feedback_pain",
    trigger_ref: recent.id,
    classification: "safety",
    title: severe ? "Hard sessions paused after pain" : "Easing off after pain",
    reason: severe
      ? "You reported pain that stopped your run. Demanding sessions for the next week are paused until you review how you feel. If pain persists, worsens, or you can't bear weight, please get it assessed by a healthcare professional."
      : "You reported pain that affected your run. Hard sessions in the next few days are paused so the area can settle. Easy running only if it feels comfortable — otherwise rest.",
    effect: `${targets.length} hard session${targets.length === 1 ? "" : "s"} paused. You can restore them from the adjustment history once you feel ready.`,
    changes: targets.map((w) => change(w, { suspended: true })),
    dedupe_key: `pain:${recent.id}`,
  };
}

/** One very hard/fatiguing session → ease the next demanding workout within 2 days (minor). */
function ruleSingleFatigue(ctx: EvalContext): Proposal | null {
  const last = runResults(ctx)[0];
  if (!last || dd(last.local_date, ctx.today) > 2) return null;
  const f = last.feedback;
  if (!f || (f.pain && f.pain !== "none" && f.pain !== "mild")) return null;
  const veryTired = f.fatigue === "very";
  const muchHarder = (f.difficulty ?? 0) >= 2;
  if (!veryTired && !muchHarder) return null;
  const next = upcoming(ctx, 3).find((w) => isDemanding(w) && w.kind !== "race" && !w.suspended);
  if (!next) return null;
  const fields = veryTired && !next.type.startsWith("long") ? easyFields(next, Math.max(3, (next.planned_distance_km ?? 6) * 0.7)) : scaledFields(next, 0.8);
  return {
    rule: "single_fatigue",
    trigger: "feedback",
    trigger_ref: last.id,
    classification: "minor",
    title: veryTired ? `Easier ${next.title.toLowerCase()} after a tough day` : `Slightly shorter ${next.title.toLowerCase()}`,
    reason: veryTired ? "You reported being very fatigued after your last run, so the next hard session becomes an easy run." : "Your last run felt much harder than expected, so the next demanding session is trimmed by about 20%.",
    effect: `${next.title} on ${next.scheduled_date}: ${r2(next.planned_distance_km ?? 0)} km → ${r2(fields.planned_distance_km ?? 0)} km.`,
    changes: [change(next, fields)],
    dedupe_key: `fatigue1:${last.id}`,
  };
}

/** Repeated "harder than expected" or unusual fatigue → reduce the coming week (major). */
function ruleRepeatedFatigue(ctx: EvalContext): Proposal | null {
  const recent = runResults(ctx).filter((r) => dd(r.local_date, ctx.today) <= 14).slice(0, 5);
  const flagged = recent.filter((r) => (r.feedback?.difficulty ?? 0) >= 1 || r.feedback?.fatigue === "unusual" || r.feedback?.fatigue === "very");
  if (recent.length < 3 || flagged.length < 3) return null;
  const week = upcoming(ctx, 7).filter((w) => w.kind === "run" && !w.suspended);
  if (!week.length) return null;
  let quality = 0;
  const changes = week.map((w) => {
    if (isHardType(w.type) && !w.type.startsWith("long") && quality++ === 0) return change(w, easyFields(w, Math.max(3, (w.planned_distance_km ?? 6) * 0.7)));
    return change(w, scaledFields(w, 0.8));
  });
  const before = r2(week.reduce((s, w) => s + (w.planned_distance_km ?? 0), 0));
  const after = r2(changes.reduce((s, c) => s + (c.fields.planned_distance_km ?? 0), 0));
  return {
    rule: "repeated_fatigue",
    trigger: "feedback_trend",
    trigger_ref: flagged[0].id,
    classification: "major",
    title: "Lighter week to absorb training",
    reason: `${flagged.length} of your last ${recent.length} runs felt harder than expected or left you unusually tired. That usually means recovery hasn't kept up, so Fuel Run suggests easing off rather than pushing on.`,
    effect: `Next 7 days: ${before} km → ${after} km, with one hard session swapped for an easy run.`,
    changes,
    dedupe_key: `fatigueN:${flagged[0].id}`,
  };
}

/** Consistent "easier than expected" quality sessions → propose a pace update (major). */
function ruleEasierTrend(ctx: EvalContext): Proposal | null {
  if (!ctx.fitnessIndex) return null;
  const q = runResults(ctx).filter((r) => dd(r.local_date, ctx.today) <= 21 && r.workout_type && isHardType(r.workout_type) && r.workout_type !== "race").slice(0, 6);
  const easier = q.filter((r) => (r.feedback?.difficulty ?? 0) <= -1 && r.completion === "as_planned" && (r.feedback?.pain ?? "none") === "none" && (r.feedback?.rpe ?? 10) <= 7);
  if (q.length < 4 || easier.length < 4) return null;
  const newIndex = Math.round((ctx.fitnessIndex + 0.8) * 10) / 10;
  const future = ctx.workouts.filter((w) => w.status === "scheduled" && w.scheduled_date >= ctx.today && w.kind === "run" && "zones" in w.targets);
  if (!future.length) return null;
  return {
    rule: "easier_trend",
    trigger: "performance_trend",
    trigger_ref: easier[0].id,
    classification: "major",
    title: "Your paces may be too easy",
    reason: `${easier.length} of your last ${q.length} quality sessions felt easier than expected with no pain reported. Rather than reacting to one fast run, Fuel Run waits for a consistent pattern like this before suggesting faster paces.`,
    effect: "Training paces become about 1.5% faster from today. Completed workouts are unchanged. A time trial is another good way to confirm the change.",
    changes: future.map((w) => change(w, retargetFields(w, newIndex, ctx.paceBias))),
    dedupe_key: `easier:${easier[0].id}`,
    meta: { fitnessIndex: newIndex, previousIndex: ctx.fitnessIndex },
  };
}

/**
 * Missed workouts: mark them missed; a key session missed in the last 2 days may
 * move to a later day this week if recovery spacing allows — otherwise it's
 * skipped. Missed mileage is never crammed into remaining days.
 */
export function ruleMissed(ctx: EvalContext): Proposal[] {
  const out: Proposal[] = [];
  const missed = ctx.workouts.filter((w) => w.status === "scheduled" && w.scheduled_date < ctx.today && (w.kind === "run" || w.kind === "strength" || w.kind === "mobility"));
  for (const m of missed) {
    const changes: Change[] = [change(m, { status: "missed" })];
    let title = `${m.title} marked as missed`;
    let reason = "No result was logged for this session. That's fine — the plan continues without trying to make up the distance.";
    const ageDays = dd(m.scheduled_date, ctx.today);
    if (m.kind === "run" && m.is_key && ageDays <= 2) {
      const slot = findMoveSlot(ctx, m);
      if (slot) {
        const replace = ctx.workouts.find((w) => w.status === "scheduled" && w.scheduled_date === slot && w.kind === "run");
        changes.length = 0;
        changes.push(change(m, { scheduled_date: slot, moved_from: m.scheduled_date }));
        if (replace) changes.push(change(replace, { status: "cancelled" }));
        title = `${m.title} moved to ${slot}`;
        reason = `You missed ${m.title.toLowerCase()} on ${m.scheduled_date}. It fits on ${slot} with enough recovery around your other hard sessions${replace ? `, replacing that day's ${replace.title.toLowerCase()}` : ""}.`;
      } else {
        reason = `You missed ${m.title.toLowerCase()}. There isn't a day left this week with enough recovery around your other key sessions, so it's skipped rather than squeezed in.`;
      }
    }
    out.push({ rule: "missed", trigger: "missed_workout", trigger_ref: m.id, classification: "minor", title, reason, effect: reason, changes, dedupe_key: `missed:${m.id}` });
  }
  return out;
}

function weekEnd(date: string): string {
  const d = parseISO(date);
  const wd = d.getDay() || 7;
  return new Date(d.getTime() + (7 - wd) * 86_400_000).toISOString().slice(0, 10);
}

/** A day this week (today or later) where the session fits without breaking recovery rules. */
export function findMoveSlot(ctx: EvalContext, w: PlanWorkout): string | null {
  const end = weekEnd(ctx.today);
  for (let d = ctx.today; d <= end; d = new Date(parseISO(d).getTime() + 86_400_000).toISOString().slice(0, 10)) {
    const occupant = ctx.workouts.find((x) => x.status === "scheduled" && x.scheduled_date === d && (x.kind === "run" || x.kind === "race") && x.id !== w.id);
    if (occupant && (occupant.is_key || occupant.kind === "race")) continue;
    const trial = ctx.workouts.filter((x) => x.id !== w.id && x.id !== occupant?.id && x.status === "scheduled").map((x) => ({ ...x, status: "scheduled" }));
    trial.push({ ...w, scheduled_date: d });
    const issues = validateSchedule(trial as never, { ability: ctx.ability, raceDate: ctx.raceDate });
    if (!issues.some((i) => i.severity === "error")) return d;
  }
  return null;
}

/** A week or more without running → ease back in (major). */
function ruleGap(ctx: EvalContext): Proposal | null {
  const lastRun = runResults(ctx)[0];
  const gap = lastRun ? dd(lastRun.local_date, ctx.today) : 99;
  const missedRuns = ctx.workouts.filter((w) => w.kind === "run" && w.scheduled_date < ctx.today && dd(w.scheduled_date, ctx.today) <= 14 && (w.status === "missed" || w.status === "scheduled"));
  if (gap < 7 || missedRuns.length < 2 || ctx.paused) return null;
  const next = upcoming(ctx, 7).filter((w) => w.kind === "run" && !w.suspended);
  if (!next.length) return null;
  const factor = gap >= 14 ? 0.6 : 0.75;
  return {
    rule: "gap_return",
    trigger: "training_gap",
    trigger_ref: `gap:${lastRun?.local_date ?? "none"}`,
    classification: "major",
    title: "Ease back in after a break",
    reason: `It's been ${gap >= 99 ? "a while" : `${gap} days`} since your last logged run. Jumping straight back to full training raises injury risk, so Fuel Run suggests a lighter week first.`,
    effect: `Next 7 days at about ${Math.round(factor * 100)}% volume, all easy.${gap >= 21 ? " After three weeks or more off, consider rebuilding the plan from your current fitness (Plan → Something changed)." : ""}`,
    changes: next.map((w) => change(w, isHardType(w.type) ? easyFields(w, Math.max(3, (w.planned_distance_km ?? 6) * factor * 0.8)) : scaledFields(w, factor))),
    dedupe_key: `gap:${lastRun?.local_date ?? "none"}`,
  };
}

/** Unplanned demanding activity the day before a hard session → nudge that session (minor). */
function ruleUnplanned(ctx: EvalContext): Proposal | null {
  const u = ctx.results.find((r) => r.completion === "unplanned" && dd(r.local_date, ctx.today) <= 1 && ((r.feedback?.rpe ?? 0) >= 7 || (r.moving_s ?? 0) >= 75 * 60));
  if (!u) return null;
  const next = upcoming(ctx, 2).find((w) => isDemanding(w) && w.kind !== "race" && !w.suspended && dd(u.local_date, w.scheduled_date) <= 1);
  if (!next) return null;
  const nextDay = new Date(parseISO(next.scheduled_date).getTime() + 86_400_000).toISOString().slice(0, 10);
  const trial = ctx.workouts.filter((x) => x.id !== next.id && x.status === "scheduled" && x.scheduled_date !== nextDay);
  const canMove = !ctx.workouts.some((x) => x.status === "scheduled" && x.scheduled_date === nextDay && (x.is_key || x.kind === "race")) && !validateSchedule([...trial, { ...next, scheduled_date: nextDay }] as never, { ability: ctx.ability, raceDate: ctx.raceDate }).some((i) => i.severity === "error");
  const occupant = ctx.workouts.find((x) => x.status === "scheduled" && x.scheduled_date === nextDay && x.kind === "run");
  const changes = canMove ? [change(next, { scheduled_date: nextDay, moved_from: next.scheduled_date }), ...(occupant ? [change(occupant, { scheduled_date: next.scheduled_date, moved_from: nextDay })] : [])] : [change(next, scaledFields(next, 0.8))];
  return {
    rule: "unplanned_load",
    trigger: "unplanned_activity",
    trigger_ref: u.id,
    classification: "minor",
    title: canMove ? `${next.title} moved back a day` : `${next.title} trimmed slightly`,
    reason: "You logged a demanding extra session. Great work — to keep quality high, your next hard session gets a little more recovery.",
    effect: canMove ? `${next.title}: ${next.scheduled_date} → ${nextDay}.` : `${next.title} reduced by about 20%.`,
    changes,
    dedupe_key: `unplanned:${u.id}`,
  };
}

/** Run every rule. Safety first; at most one change touches any workout. */
export function evaluate(ctx: EvalContext): Proposal[] {
  if (ctx.paused) return ruleMissed({ ...ctx, workouts: ctx.workouts.filter(() => false) });
  const all = [rulePain(ctx), ...ruleMissed(ctx), ruleSingleFatigue(ctx), ruleRepeatedFatigue(ctx), ruleUnplanned(ctx), ruleGap(ctx), ruleEasierTrend(ctx)].filter((p): p is Proposal => Boolean(p));
  const touched = new Set<string>();
  const out: Proposal[] = [];
  for (const p of all) {
    if (p.classification !== "major" && p.changes.some((c) => touched.has(c.id))) continue;
    if (p.classification === "major" && p.changes.some((c) => touched.has(c.id))) {
      // Majors are proposals; they'll be re-evaluated against the latest revisions when approved.
      p.changes = p.changes.filter((c) => !touched.has(c.id));
      if (!p.changes.length) continue;
    }
    if (p.classification !== "major") p.changes.forEach((c) => touched.add(c.id));
    out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------------------------------- "something changed" workflows

export type AwayMode = "none" | "easy" | "easy_long" | "reduced" | "full";

/** Vacation / limited availability between start and end (inclusive). */
export function vacationChanges(workouts: PlanWorkout[], start: string, end: string, mode: AwayMode, maxMin?: number | null): Change[] {
  const out: Change[] = [];
  const inRange = workouts.filter((w) => w.status === "scheduled" && w.scheduled_date >= start && w.scheduled_date <= end && w.kind !== "race");
  for (const w of inRange) {
    if (mode === "full") continue;
    if (w.kind !== "run" || mode === "none") {
      out.push(change(w, { status: "cancelled" }));
      continue;
    }
    const capKm = maxMin && (w.planned_duration_min ?? 0) > maxMin ? (w.planned_distance_km ?? 0) * (maxMin / (w.planned_duration_min ?? maxMin)) : null;
    if (mode === "easy" || (mode === "easy_long" && !w.type.startsWith("long"))) {
      if (isHardType(w.type)) out.push(change(w, easyFields(w, Math.max(3, Math.min(capKm ?? 99, (w.planned_distance_km ?? 6) * 0.7)))));
      else if (capKm) out.push(change(w, scaledFields(w, Math.max(0.4, capKm / (w.planned_distance_km || 1)))));
    } else if (mode === "reduced") out.push(change(w, scaledFields(w, Math.min(0.7, capKm ? capKm / (w.planned_distance_km || 1) : 0.7))));
    else if (capKm) out.push(change(w, scaledFields(w, Math.max(0.4, capKm / (w.planned_distance_km || 1)))));
  }
  // Coming back after a week or more without running: the first 3 days back are easy.
  if (mode === "none" && dd(start, end) >= 6) {
    const after = workouts.filter((w) => w.status === "scheduled" && w.kind === "run" && w.scheduled_date > end && dd(end, w.scheduled_date) <= 4 && isHardType(w.type));
    for (const w of after) out.push(change(w, easyFields(w, Math.max(3, (w.planned_distance_km ?? 6) * 0.6))));
  }
  return out;
}

export type FeelingLevel = "reduced" | "easy_long" | "short_easy" | "no_running";

/** "Not feeling 100%" (illness / unusual fatigue / minor aches) for a number of days, then a graded return. */
export function notFeelingChanges(workouts: PlanWorkout[], today: string, days: number, level: FeelingLevel, returnSpeed: "slow" | "balanced" | "quick"): Change[] {
  const out: Change[] = [];
  const end = new Date(parseISO(today).getTime() + (days - 1) * 86_400_000).toISOString().slice(0, 10);
  for (const w of workouts.filter((x) => x.status === "scheduled" && x.scheduled_date >= today && x.scheduled_date <= end && x.kind !== "race")) {
    if (level === "no_running" || w.kind !== "run") out.push(change(w, { status: "cancelled" }));
    else if (level === "short_easy") out.push(change(w, easyFields(w, Math.min(5, Math.max(2.5, (w.planned_distance_km ?? 5) * 0.5)))));
    else if (level === "easy_long") out.push(change(w, isHardType(w.type) && !w.type.startsWith("long") ? easyFields(w, Math.max(3, (w.planned_distance_km ?? 6) * 0.7)) : scaledFields(w, 0.85)));
    else out.push(change(w, isHardType(w.type) ? scaledFields(w, 0.75) : scaledFields(w, 0.85)));
  }
  const rampDays = returnSpeed === "slow" ? 7 : returnSpeed === "balanced" ? 4 : 2;
  for (const w of workouts.filter((x) => x.status === "scheduled" && x.kind === "run" && x.scheduled_date > end && dd(end, x.scheduled_date) <= rampDays)) {
    if (isHardType(w.type) && !w.type.startsWith("long")) out.push(change(w, easyFields(w, Math.max(3, (w.planned_distance_km ?? 6) * 0.7))));
    else if (w.type.startsWith("long")) out.push(change(w, scaledFields(w, returnSpeed === "quick" ? 0.85 : 0.7)));
  }
  return out;
}

/** Pause: everything in [start, end] is suspended (kept, not deleted) so resuming restores it. */
export function pauseChanges(workouts: PlanWorkout[], start: string, end: string | null): Change[] {
  return workouts.filter((w) => w.status === "scheduled" && w.scheduled_date >= start && (!end || w.scheduled_date <= end) && !w.suspended).map((w) => change(w, { suspended: true }));
}

/** Resume after a pause: unsuspend, with a graded return for the first ~10 days based on time away. */
export function resumeChanges(workouts: PlanWorkout[], today: string, daysAway: number): Change[] {
  const out: Change[] = [];
  const ramp = daysAway >= 21 ? 14 : daysAway >= 7 ? 7 : 3;
  const factor = daysAway >= 21 ? 0.6 : daysAway >= 7 ? 0.75 : 0.9;
  for (const w of workouts.filter((x) => x.status === "scheduled" && x.scheduled_date >= today && (x.suspended || dd(today, x.scheduled_date) < ramp))) {
    const fields: Fields = { suspended: false };
    if (dd(today, w.scheduled_date) < ramp && w.kind === "run") Object.assign(fields, isHardType(w.type) && !w.type.startsWith("long") ? easyFields(w, Math.max(3, (w.planned_distance_km ?? 6) * factor)) : scaledFields(w, factor));
    if (Object.keys(fields).length === 1 && !w.suspended) continue;
    out.push(change(w, fields));
  }
  return out;
}

/** Undo: reverse a change set (after → before), using the revision each change produced. */
export function reverseChanges(changes: Array<Change & { revision_after?: number }>): Change[] {
  return changes.map((c) => (c.op === "insert" ? { id: c.id, expected_revision: 1, before: { status: "scheduled" }, fields: { status: "cancelled" } } : { id: c.id, expected_revision: c.revision_after ?? c.expected_revision + 1, before: c.fields, fields: c.before }));
}
