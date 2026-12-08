import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dedupeImports, type WorkoutForAdjust } from "../activity/adjust";
import { addDaysIso, weekStartOf } from "../dates";
import { hrZones } from "./intensity";
import { pacesFromEasyPace, pacesFromIndex, DEFAULT_EASY_PACE, type PaceBias } from "./performance";
import { prefsOf, type RunnerProfileRow } from "./profile";

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/**
 * Recent running summarised from activity Fuel already has (Garmin, Apple
 * Health, Strava, manual workouts), each session counted once. Used to
 * pre-fill onboarding; the user confirms or corrects it.
 */
export async function recentRunningFromFuel(supabase: SupabaseClient, today: string) {
  const from = addDaysIso(today, -42);
  const { data } = await supabase.from("exercise_entries").select("id, activity, status, source, excluded, matched_entry_id, local_date, logged_at, distance_km, duration_min, external_id, source_meta").eq("activity", "running").eq("status", "completed").eq("excluded", false).neq("source", "strava").gte("local_date", from).lte("local_date", today);
  const rows = (data ?? []).map((r) => ({ ...r, distance_km: n(r.distance_km), duration_min: n(r.duration_min), calories: null })) as Array<WorkoutForAdjust & { local_date: string; distance_km: number | null }>;
  const imports = dedupeImports(rows.filter((r) => r.source !== "manual"));
  const importIds = new Set(rows.filter((r) => r.source !== "manual").map((r) => r.id));
  const manual = rows.filter((r) => r.source === "manual" && !(r.matched_entry_id && importIds.has(r.matched_entry_id)));
  const runs = [...imports, ...manual];
  if (runs.length < 3) return null;
  const weeks = new Map<string, number>();
  for (const r of runs) weeks.set(weekStartOf(r.local_date), (weeks.get(weekStartOf(r.local_date)) ?? 0) + (r.distance_km ?? 0));
  const totals = [...weeks.values()];
  const withPace = runs.filter((r) => r.distance_km && r.duration_min && r.distance_km >= 3);
  const paces = withPace.map((r) => ((r.duration_min ?? 0) * 60) / (r.distance_km ?? 1)).sort((a, b) => a - b);
  // Typical easy pace ≈ the slower half of recent runs (median of the slower half).
  const easyPace = paces.length >= 3 ? paces[Math.floor(paces.length * 0.7)] : null;
  const longest = runs.reduce((m, r) => ((r.distance_km ?? 0) > (m?.distance_km ?? 0) ? r : m), runs[0]);
  return {
    runs: runs.length,
    runsPerWeek: Math.round((runs.length / 6) * 10) / 10,
    weeklyKm: Math.round((totals.reduce((s, x) => s + x, 0) / 6) * 10) / 10,
    peakWeeklyKm: Math.round(Math.max(...totals) * 10) / 10,
    longestKm: Math.round((longest.distance_km ?? 0) * 10) / 10,
    longestDate: longest.local_date,
    easyPace: easyPace ? Math.round(easyPace) : null,
    sources: [...new Set(runs.map((r) => r.source))],
  };
}

/** Current pace ranges and HR zones for display (deterministic). */
export function currentIntensity(runner: RunnerProfileRow | null, age: number | null) {
  const prefs = prefsOf(runner);
  const index = runner?.fitness?.index ?? null;
  const paces = index ? pacesFromIndex(index, prefs.paceBias as PaceBias) : pacesFromEasyPace(runner?.baseline?.easyPace ?? DEFAULT_EASY_PACE[runner?.ability ?? "recreational"] ?? 420);
  return { index, effortLed: !index, paces, hr: hrZones(runner?.heart_rate ?? {}, age) };
}
