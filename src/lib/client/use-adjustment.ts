"use client";
import { useMemo } from "react";
import { computeAdjustment, settingsForDate, type Adjustment } from "@/lib/activity/adjust";
import { targetsForDate } from "@/lib/nutrition/goals";
import type { DayResponse, MeResponse } from "./hooks";

/** Same engine as the server: adjusted targets for one date. */
export function useAdjustment(me: MeResponse | undefined, day: DayResponse | undefined, date: string | null): Adjustment | null {
  return useMemo(() => {
    if (!me || !day || !date) return null;
    const t = targetsForDate(me.goals, date);
    if (!t) return null;
    const s = settingsForDate(me.activitySettings ?? [], date);
    const imported = day.imported.find((r) => r.source === s.primary_source) ?? null;
    const workouts = day.exercise.filter((w) => (s.mode === "manual" ? true : w.source === "manual"));
    return computeAdjustment({ targets: t, settings: s, date, imported, workouts });
  }, [me, day, date]);
}
