import "server-only";
import { randomUUID } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { differenceInCalendarDays, parseISO } from "date-fns";
import type { Profile } from "../api";
import { addDaysIso } from "../dates";
import { ADAPT_VERSION, easyFields, type Change } from "./adapt";
import { recoveryDays } from "./race";
import { applyChanges, loadWorkouts, syncNutrition, type PlanRow } from "./server";
import { computeTotals, isHardType } from "./workout-model";
import * as W from "./workouts";

/**
 * Add a B/C race to the active plan: it replaces that day's run, sessions just
 * before it are eased, and recovery after it scales with distance and effort.
 * An all-out race close to a long run replaces the long run.
 */
export async function integrateRace(supabase: SupabaseClient, profile: Profile, plan: PlanRow, race: { id: string; name: string; race_date: string; distance_km: number; priority: string; race_effort: "race" | "controlled" | "training" }) {
  if (race.race_date < plan.start_date || race.race_date > plan.end_date) return { integrated: false, reason: "outside_plan" };
  const effort = plan.race_id && plan.end_date && differenceInCalendarDays(parseISO(plan.end_date), parseISO(race.race_date)) < 14 && race.race_effort === "race" ? "controlled" : race.race_effort;
  const after = recoveryDays(race.distance_km, effort);
  const ws = await loadWorkouts(supabase, plan.id, addDaysIso(race.race_date, -3), addDaysIso(race.race_date, after));
  const changes: Change[] = [];
  const snap = (w: (typeof ws)[number], fields: Change["fields"]): Change => {
    const before: Record<string, unknown> = {};
    for (const k of Object.keys(fields)) before[k] = (w as unknown as Record<string, unknown>)[k] ?? null;
    return { id: w.id, expected_revision: w.revision, before: before as Change["fields"], fields };
  };
  for (const w of ws.filter((x) => x.status === "scheduled")) {
    const diff = differenceInCalendarDays(parseISO(w.scheduled_date), parseISO(race.race_date));
    if (diff === 0 && (w.kind === "run" || w.kind === "race")) changes.push(snap(w, { status: "cancelled" }));
    else if (w.kind === "run" && ((diff < 0 && -diff <= (effort === "race" ? 2 : 1)) || (diff > 0 && diff <= after))) {
      if (w.type.startsWith("long") && effort === "race" && Math.abs(diff) <= 2) changes.push(snap(w, easyFields(w, Math.min(6, (w.planned_distance_km ?? 6) * 0.4), "recovery")));
      else if (isHardType(w.type) && !w.type.startsWith("long")) changes.push(snap(w, easyFields(w, Math.min(8, Math.max(3, (w.planned_distance_km ?? 6) * 0.7)))));
      else if (w.type.startsWith("long") && diff > 0 && diff <= after) changes.push(snap(w, easyFields(w, Math.max(4, (w.planned_distance_km ?? 8) * 0.6))));
    }
  }
  const tmpl = ws.find((w) => w.kind === "run" && "zones" in w.targets);
  const targets = tmpl?.targets ?? {};
  const b = W.race(race.distance_km, race.name);
  const t = computeTotals(b.structure, "zones" in targets ? targets.zones : {});
  const id = randomUUID();
  changes.push({
    op: "insert",
    id,
    expected_revision: 0,
    before: {},
    fields: { scheduled_date: race.race_date, kind: "race", type: "race", title: `${race.name} (${race.priority} race)`, phase: tmpl?.phase ?? "build", planned_distance_km: t.distanceKm, distance_estimated_km: 0, planned_duration_min: t.durationMin, difficulty: effort === "race" ? 5 : effort === "controlled" ? 4 : 3, is_key: effort !== "training", purpose: effort === "race" ? "Tune-up race — a full effort that also tests your fitness." : effort === "controlled" ? "Run this race at a controlled, strong effort — not all-out." : "Enjoy this race as a training run.", structure: b.structure, targets, race_id: race.id } as unknown as Change["fields"],
  });
  await applyChanges(supabase, plan.id, changes, { trigger: "race_added", trigger_ref: race.id, classification: "major", status: "applied", title: `Added ${race.name}`.slice(0, 160), reason: `${race.name} is now in your plan as a ${effort === "race" ? "full effort" : effort === "controlled" ? "controlled effort" : "training run"}. Hard sessions nearby are eased and you get about ${after} days of easier running afterwards.`, rule: "race_added", algorithm_version: ADAPT_VERSION });
  await supabase.from("races").update({ plan_id: plan.id }).eq("id", race.id);
  await syncNutrition(supabase, profile, plan.id).catch(() => undefined);
  return { integrated: true, effort, recoveryDays: after };
}
