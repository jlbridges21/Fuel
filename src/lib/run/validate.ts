/**
 * Deterministic plan validation. Every generated plan, and every change made by
 * the adaptive engine, rescheduling or a coach-proposed action, passes through
 * these checks before it is saved. Errors block saving; warnings are surfaced.
 */
import { differenceInCalendarDays, parseISO } from "date-fns";
import { computeTotals, isHardType, type Segment, type Targets } from "./workout-model";
import type { Ability } from "./workouts";

export interface ValidationIssue {
  code: string;
  severity: "error" | "warning";
  message: string;
  date?: string;
}

export interface ValidatableWorkout {
  scheduled_date: string;
  kind: string;
  type: string;
  title?: string;
  planned_distance_km: number | null;
  distance_estimated_km?: number;
  planned_duration_min: number | null;
  difficulty?: number | null;
  is_key?: boolean;
  structure: Segment[];
  targets: Targets | Record<string, never>;
  status?: string;
  week_number?: number;
}

const days = (a: string, b: string) => differenceInCalendarDays(parseISO(b), parseISO(a));
const isRunKind = (k: string) => k === "run" || k === "race";
const active = (w: ValidatableWorkout) => !w.status || !["cancelled", "skipped", "missed"].includes(w.status);
export const isDemanding = (w: Pick<ValidatableWorkout, "kind" | "type" | "difficulty">) => isRunKind(w.kind) && (isHardType(w.type) || (w.difficulty ?? 0) >= 4);

/** Checks that apply to a single workout. */
export function validateWorkout(w: ValidatableWorkout): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const err = (code: string, message: string) => out.push({ code, severity: "error", message, date: w.scheduled_date });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(w.scheduled_date) || Number.isNaN(Date.parse(w.scheduled_date))) err("bad_date", "Invalid workout date.");
  if (!isRunKind(w.kind)) return out;
  if (!w.structure.length) err("empty", `${w.title ?? w.type} has no structure.`);
  for (const seg of w.structure) {
    const steps = seg.kind === "repeat" ? seg.steps : [seg];
    if (seg.kind === "repeat" && (!Number.isInteger(seg.times) || seg.times < 1 || seg.times > 40)) err("bad_repeat", "Invalid repeat count.");
    for (const s of steps) {
      if ((s.distance_m ?? 0) < 0 || (s.duration_s ?? 0) < 0) err("negative", "Negative distance or duration.");
      if (!s.distance_m && !s.duration_s) err("empty_step", "A workout step has no distance or duration.");
    }
  }
  const zones = "zones" in w.targets ? w.targets.zones : {};
  for (const [z, r] of Object.entries(zones)) if (r && (r.min <= 0 || r.max <= 0 || r.min > r.max)) err("bad_pace", `Invalid pace range for ${z}.`);
  const t = computeTotals(w.structure, zones);
  if (w.planned_distance_km !== null && Math.abs(t.distanceKm - w.planned_distance_km) > 0.06) err("total_mismatch", `${w.title ?? w.type}: planned distance doesn't match its segments.`);
  if ((w.planned_distance_km ?? 0) <= 0 && w.kind === "run") err("zero_distance", `${w.title ?? w.type} has no distance.`);
  if ((w.planned_distance_km ?? 0) > 120 && w.kind === "run") err("too_long", "A single training run is unrealistically long.");
  return out;
}

export interface PlanContext {
  ability: Ability;
  availableDays?: number[];
  raceDate: string | null;
  startKm?: number;
  limitations?: { avoidHills?: boolean; avoidSpeed?: boolean; painNow?: boolean } | null;
}

/** Checks across workouts (schedule coherence, recovery spacing, progression). */
export function validateSchedule(workouts: ValidatableWorkout[], ctx: PlanContext): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const runs = workouts.filter((w) => isRunKind(w.kind) && active(w)).sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date));
  const byDate = new Map<string, ValidatableWorkout[]>();
  for (const w of runs) byDate.set(w.scheduled_date, [...(byDate.get(w.scheduled_date) ?? []), w]);
  for (const [d, list] of byDate) if (list.length > 1) out.push({ code: "double_run", severity: "error", message: `Two runs are scheduled on ${d}.`, date: d });

  const hard = runs.filter(isDemanding);
  for (let k = 1; k < hard.length; k++) {
    const gap = days(hard[k - 1].scheduled_date, hard[k].scheduled_date);
    // Back-to-back long runs (ultra) are deliberate; everything else needs a day between.
    const b2b = hard[k - 1].type.startsWith("long") && hard[k].type.startsWith("long");
    if (gap < 2 && !b2b) out.push({ code: "consecutive_hard", severity: "error", message: `Hard sessions on consecutive days (${hard[k - 1].scheduled_date} and ${hard[k].scheduled_date}).`, date: hard[k].scheduled_date });
  }
  if (ctx.raceDate) {
    const race = runs.find((w) => w.kind === "race" && w.scheduled_date === ctx.raceDate);
    if (!race) out.push({ code: "no_race", severity: "error", message: "The race isn't on the race date." });
    for (const w of hard) {
      const d = days(w.scheduled_date, ctx.raceDate);
      if (w.kind !== "race" && d > 0 && d <= 3) out.push({ code: "hard_before_race", severity: "error", message: "Hard session in the last three days before the race.", date: w.scheduled_date });
    }
    if (runs.some((w) => w.scheduled_date > ctx.raceDate!)) out.push({ code: "after_race", severity: "error", message: "Workouts are scheduled after the race." });
  }
  // Beginners: no high-intensity interval sessions.
  if (ctx.ability === "new" && runs.some((w) => ["intervals", "intervals_time", "time_trial", "threshold"].includes(w.type))) out.push({ code: "beginner_intensity", severity: "error", message: "Interval sessions aren't appropriate for a new runner." });
  if (ctx.limitations?.avoidHills && runs.some((w) => w.type === "hills")) out.push({ code: "limitation_hills", severity: "error", message: "Hill sessions were scheduled despite your limitation." });
  if (ctx.limitations?.avoidSpeed && runs.some((w) => ["intervals", "intervals_time", "hills", "threshold", "tempo", "race_pace", "time_trial"].includes(w.type))) out.push({ code: "limitation_speed", severity: "error", message: "Fast sessions were scheduled despite your limitation." });
  if (ctx.availableDays?.length) {
    const avail = new Set(ctx.availableDays);
    for (const w of runs) {
      const wd = parseISO(w.scheduled_date).getDay() || 7;
      if (!avail.has(wd) && w.kind !== "race") out.push({ code: "unavailable_day", severity: "warning", message: `A run is scheduled on a day you marked unavailable (${w.scheduled_date}).`, date: w.scheduled_date });
    }
  }
  return out;
}

/** Full-plan validation including weekly totals and progression. */
export function validatePlan(plan: { workouts: ValidatableWorkout[]; weeks: Array<{ week_number: number; planned_km: number; is_cutback: boolean; phase: string }> }, ctx: PlanContext): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  for (const w of plan.workouts) out.push(...validateWorkout(w));
  out.push(...validateSchedule(plan.workouts, ctx));
  const seen = new Set<string>();
  for (const w of plan.workouts) {
    const k = `${w.scheduled_date}|${w.kind}|${w.type}|${w.title}`;
    if (seen.has(k)) out.push({ code: "duplicate", severity: "error", message: `Duplicate workout on ${w.scheduled_date}.`, date: w.scheduled_date });
    seen.add(k);
  }
  for (const wk of plan.weeks) {
    const sum = plan.workouts.filter((w) => w.week_number === wk.week_number && isRunKind(w.kind)).reduce((s, w) => s + (w.planned_distance_km ?? 0), 0);
    if (Math.abs(sum - wk.planned_km) > 0.05) out.push({ code: "week_total", severity: "error", message: `Week ${wk.week_number} total doesn't match its workouts.` });
  }
  // Progression: no week may exceed the previous non-cutback week by more than the allowed step (with tolerance).
  let ref = ctx.startKm ?? 0;
  for (const wk of plan.weeks) {
    if (wk.phase === "taper" || wk.phase === "race") continue;
    // Run/walk weeks are time-based (mostly walking early on), so their distance isn't a load measure.
    const wkRuns = plan.workouts.filter((x) => x.week_number === wk.week_number && isRunKind(x.kind));
    if (wkRuns.length && wkRuns.every((x) => x.type === "run_walk")) {
      ref = Math.max(ref, wk.planned_km);
      continue;
    }
    if (ref > 0) {
      const allowed = ref + Math.max(5, ref * 0.25);
      if (wk.planned_km > allowed && !wk.is_cutback) out.push({ code: "progression", severity: "error", message: `Week ${wk.week_number} increases volume too quickly.` });
    }
    if (!wk.is_cutback) ref = Math.max(ref, wk.planned_km);
  }
  // Long run share of weekly volume.
  for (const w of plan.workouts.filter((x) => x.type.startsWith("long"))) {
    const wk = plan.weeks.find((x) => x.week_number === w.week_number);
    const n = plan.workouts.filter((x) => x.week_number === w.week_number && isRunKind(x.kind)).length;
    const limit = n <= 2 ? 0.72 : n === 3 ? 0.6 : 0.55;
    if (wk && wk.planned_km > 0 && (w.planned_distance_km ?? 0) > Math.max(6, wk.planned_km * limit)) out.push({ code: "long_share", severity: "error", message: `The long run in week ${wk.week_number} is too large a share of the week.`, date: w.scheduled_date });
  }
  return out;
}
