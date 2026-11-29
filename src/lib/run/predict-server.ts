import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { recentRunningFromFuel } from "./context";
import { predictRace, type PredictionResult } from "./performance";
import type { RunnerProfileRow } from "./profile";

/** Predictions use the current fitness estimate and actual recent training (falls back to onboarding answers). */
export async function predictionContext(supabase: SupabaseClient, runner: RunnerProfileRow | null, today: string) {
  const recent = await recentRunningFromFuel(supabase, today).catch(() => null);
  return {
    index: runner?.fitness?.index ?? null,
    confidence: (runner?.fitness?.confidence ?? "none") as "high" | "moderate" | "low" | "none",
    weeklyKm: recent?.weeklyKm ?? runner?.baseline?.weeklyKm ?? 0,
    longestKm: recent?.longestKm ?? runner?.baseline?.longestKm ?? 0,
    fromActivity: Boolean(recent),
  };
}

export function predictFor(ctx: Awaited<ReturnType<typeof predictionContext>>, km: number, terrain?: string | null, elevation?: number | null): PredictionResult | null {
  if (!ctx.index) return null;
  return predictRace(ctx.index, km, { weeklyKm: ctx.weeklyKm, longestKm: ctx.longestKm, confidence: ctx.confidence, terrain: (terrain ?? null) as never, elevationGainM: elevation ?? null });
}
