"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import type { Segment, Targets } from "@/lib/run/workout-model";
import type { RunnerProfileRow } from "@/lib/run/profile";
import type { ZonePaces } from "@/lib/run/performance";
import type { HrZones } from "@/lib/run/intensity";
import { api } from "./api";
import { useMe } from "./hooks";

export interface RunWorkout {
  id: string;
  plan_id: string;
  plan_version: number;
  scheduled_date: string;
  kind: "run" | "strength" | "mobility" | "cross" | "race";
  type: string;
  title: string;
  phase: string | null;
  planned_distance_km: number | null;
  distance_estimated_km: number;
  planned_duration_min: number | null;
  difficulty: number | null;
  is_key: boolean;
  purpose: string | null;
  structure: Segment[];
  targets: Targets | Record<string, never>;
  session: Record<string, unknown> | null;
  race_id: string | null;
  status: "scheduled" | "completed" | "partial" | "skipped" | "missed" | "cancelled";
  suspended: boolean;
  moved_from: string | null;
  exercise_entry_id: string | null;
  revision: number;
  notes: string | null;
  has_result?: boolean;
  result?: RunResult | null;
}

export interface RunResult {
  id: string;
  workout_id: string | null;
  local_date: string;
  activity_type: string;
  completion: string;
  distance_km: number | null;
  moving_s: number | null;
  elapsed_s?: number | null;
  avg_pace_s_per_km: number | null;
  avg_hr?: number | null;
  max_hr?: number | null;
  elevation_gain_m?: number | null;
  calories?: number | null;
  source: string;
  provenance?: Record<string, string | boolean>;
  notes?: string | null;
  workout_feedback?: Array<Record<string, unknown>> | Record<string, unknown> | null;
  workout_splits?: Array<{ id: string; position: number; kind: string; distance_m: number | null; duration_s: number | null; avg_hr: number | null; recovery_s: number | null; completed: boolean }>;
}

export interface Adjustment {
  id: string;
  title: string;
  reason: string;
  effect: string | null;
  classification: "minor" | "major" | "safety";
  status: string;
  rule: string;
  created_at: string;
  changes?: Array<{ id: string; before: Record<string, unknown>; fields: Record<string, unknown> }>;
}

export interface TodayResponse {
  onboarding: string;
  today: string;
  plan: null | { id: string; title: string; status: string; goal_type: string; start_date: string; end_date: string; version: number; week: number | null; totalWeeks: number | null; phase: string | null; focus: string | null; cutback: boolean };
  race: null | { id: string; name: string; race_date: string; distance_km: number; target_time_s: number | null; label: string; daysUntil: number };
  todayWorkouts: RunWorkout[];
  week: { start: string; plannedKm: number; completedKm: number; plannedRuns: number; completedRuns: number; days: Array<{ id: string; date: string; kind: string; type: string; status: string; suspended: boolean }> };
  upcoming: RunWorkout[];
  proposals: Adjustment[];
  recentAdjustments: Adjustment[];
  pause: null | { id: string; reason: string; start_date: string; end_date: string | null };
  suggestions: Array<{ activity: { id: string; local_date: string; distance_km: number | null; duration_min: number | null; source: string }; workout: { id: string; title: string; scheduled_date: string; planned_distance_km: number | null } }>;
  needsFeedback: RunResult[];
  todayResults: RunResult[];
  insights: string[];
  nutrition: null | { target: number; eaten: number; protein: number; proteinTarget: number; carbs: number; carbsTarget: number };
  preferences: Record<string, unknown>;
}

export function useRunToday(enabled = true) {
  return useQuery({ queryKey: ["run", "today"], queryFn: () => api<TodayResponse>("/api/run/today"), enabled, staleTime: 20_000 });
}

export interface RunProfileResponse {
  today: string;
  runner: RunnerProfileRow | null;
  ability: null | { key: string; label: string; text: string };
  intensity: { index: number | null; effortLed: boolean; paces: ZonePaces; hr: HrZones | null };
  age: number | null;
  bodyWeight: { kg: number | null; source: string | null; date: string | null };
  recentFromFuel: null | { runs: number; runsPerWeek: number; weeklyKm: number; peakWeeklyKm: number; longestKm: number; longestDate: string; easyPace: number | null; sources: string[] };
  plan: null | { id: string; title: string; status: string; start_date: string; end_date: string; goal_type: string };
  fitnessHistory: Array<{ index_value: number | null; confidence: string; reason: string; created_at: string }>;
}

export function useRunProfile() {
  return useQuery({ queryKey: ["run", "profile"], queryFn: () => api<RunProfileResponse>("/api/run/profile"), staleTime: 30_000 });
}

/** Invalidate everything Fuel Run shows (and Fuel's day view, which shows planned runs). */
export function useRefreshRun() {
  const qc = useQueryClient();
  return useCallback(() => {
    qc.invalidateQueries({ queryKey: ["run"] });
    qc.invalidateQueries({ queryKey: ["day"] });
    qc.invalidateQueries({ queryKey: ["activity-history"] });
  }, [qc]);
}

export function useUnits(): "imperial" | "metric" {
  return useMe().data?.profile.units ?? "imperial";
}

export const feedbackOf = (r: RunResult | null | undefined) => (r ? ((Array.isArray(r.workout_feedback) ? r.workout_feedback[0] : r.workout_feedback) as Record<string, unknown> | null | undefined) ?? null : null);
