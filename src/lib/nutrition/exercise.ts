/** MET values (Compendium of Physical Activities, typical moderate intensity). */
export const MET: Record<string, number> = {
  walking: 3.5,
  running: 9.8,
  cycling: 7.5,
  strength: 5.0,
  swimming: 7.0,
  sports: 7.0,
  other: 4.0,
};

/**
 * Deterministic estimate: kcal ≈ MET × body weight (kg) × hours.
 * Returns null without a known body weight. Clearly labeled as an estimate in the UI.
 */
export function estimateExerciseCalories(activity: string, durationMin: number, weightKg: number | null): number | null {
  if (!weightKg || !(durationMin > 0)) return null;
  const met = MET[activity] ?? MET.other;
  return Math.round(met * weightKg * (durationMin / 60));
}
