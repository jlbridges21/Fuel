"use client";
import { useMemo } from "react";
import { computeAdjustment, settingsForDate, stravaExpiredOnOrBefore, type Adjustment, type WorkoutForAdjust } from "@/lib/activity/adjust";
import { targetsForDate } from "@/lib/nutrition/goals";
import type { DayResponse, MeResponse } from "./hooks";

/** Same engine and inputs as the server (`adjustmentFor`), for one date of the Home dashboard. */
export function dayAdjustment(me: MeResponse, day: DayResponse, date: string, extra: WorkoutForAdjust[] = []): Adjustment | null {
  const t = targetsForDate(me.goals, date);
  if (!t) return null;
  const s = settingsForDate(me.activitySettings ?? [], date);
  const imported = day.imported.find((r) => r.source === s.primary_source) ?? null;
  const start = me.health?.starting_weight_kg ? Number(me.health.starting_weight_kg) : null;
  return computeAdjustment({ targets: t, settings: s, date, imported, workouts: [...day.exercise, ...extra], bodyKg: day.weights[0]?.weight_kg ?? start, dayOverride: day.plan?.override_kcal ?? null, stravaExpiredOnOrBefore: stravaExpiredOnOrBefore(new Date(), me.stravaRetentionDays ?? 7), training: day.training ?? null });
}

export function useAdjustment(me: MeResponse | undefined, day: DayResponse | undefined, date: string | null): Adjustment | null {
  return useMemo(() => (me && day && date ? dayAdjustment(me, day, date) : null), [me, day, date]);
}
