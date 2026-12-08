/**
 * Training-aware macros: shift grams between carbs, protein and fat around
 * training without changing the day's calories (calories for the work itself
 * come from the activity bonus). Deterministic, sports-nutrition based:
 *
 *  - Day before a long run: +0.75 g/kg carbs (max 90 g) to top up glycogen.
 *  - Long-run day:          +0.5 g/kg carbs (max 60 g) for fuel and recovery.
 *    (Back-to-back days use the larger of the two, not both.)
 *  - Lifting day:           +0.3 g/kg protein (15–35 g, total ≤ 2.4 g/kg).
 *
 * Extra carbs are taken from fat; extra protein from carbs (from fat when carbs
 * were just increased). Fat never drops below 0.6 g/kg or 20 % of calories.
 */

export interface TrainingDay {
  /** Planned or done: a run of ≥ 75 min / ≥ 16 km, or titled "long run". */
  longRun: boolean;
  run: boolean;
  /** Strength / lifting session. */
  lift: boolean;
  /** Short labels for display, e.g. "Long run · 10 mi" or "Lifting". */
  labels: string[];
}

export const EMPTY_TRAINING_DAY: TrainingDay = { longRun: false, run: false, lift: false, labels: [] };

export interface Macros {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export interface FuelingShift {
  protein: number;
  carbs: number;
  fat: number;
  /** One short line per reason, e.g. "Long run tomorrow · +60 g carbs". */
  reasons: string[];
  /** Calendar/schedule labels behind the shift. */
  sessions: { today: string[]; tomorrow: string[] };
}

const DEFAULT_KG = 75;

export function fuelingShift(base: Macros, weightKg: number | null | undefined, today: TrainingDay | null, tomorrow: TrainingDay | null): FuelingShift | null {
  const kg = weightKg && weightKg > 30 ? weightKg : DEFAULT_KG;
  const t = today ?? EMPTY_TRAINING_DAY;
  const n = tomorrow ?? EMPTY_TRAINING_DAY;
  if (!t.longRun && !n.longRun && !t.lift) return null;

  let protein = 0;
  let carbs = 0;
  let fat = 0;
  const reasons: string[] = [];
  const fatFloor = Math.max(0.6 * kg, (base.calories * 0.2) / 9);
  let fatRoom = Math.max(0, base.fat_g - fatFloor);

  // Carbs around long runs (taken from fat).
  const wantCarbs = Math.max(n.longRun ? Math.min(0.75 * kg, 90) : 0, t.longRun ? Math.min(0.5 * kg, 60) : 0);
  if (wantCarbs > 0) {
    const fatOut = Math.min(fatRoom, (wantCarbs * 4) / 9);
    const added = Math.round((fatOut * 9) / 4);
    if (added >= 5) {
      carbs += added;
      fat -= Math.round(fatOut);
      fatRoom -= fatOut;
      reasons.push(`${n.longRun ? "Long run tomorrow" : "Long run today"} · +${added} g carbs`);
    }
  }

  // Protein on lifting days (taken from carbs, or from fat if carbs were just raised).
  if (t.lift) {
    const cap = Math.max(0, 2.4 * kg - base.protein_g);
    const want = Math.min(cap, Math.max(15, Math.min(35, 0.3 * kg)));
    if (carbs === 0) {
      // Same calories per gram: swap carbs for protein, keeping at least 100 g carbs.
      const take = Math.round(Math.min(want, Math.max(0, base.carbs_g - 100)));
      if (take >= 5) {
        protein += take;
        carbs -= take;
        reasons.push(`Lifting day · +${take} g protein`);
      }
    } else {
      // Carbs were just raised: take protein from fat first, then from part of that carb boost.
      const fatOut = Math.min(fatRoom, (want * 4) / 9);
      const fromFat = Math.round((fatOut * 9) / 4);
      const fromCarbBoost = Math.round(Math.min(want - fromFat, carbs / 2));
      const add = fromFat + Math.max(0, fromCarbBoost);
      if (add >= 5) {
        protein += add;
        fat -= Math.round(fatOut);
        fatRoom -= fatOut;
        carbs -= Math.max(0, fromCarbBoost);
        reasons.push(`Lifting day · +${add} g protein`);
        // Keep the long-run line accurate after sharing the boost.
        const i = reasons.findIndex((r) => r.includes("g carbs"));
        if (i >= 0) reasons[i] = reasons[i].replace(/\+\d+ g carbs/, `+${carbs} g carbs`);
      }
    }
  }

  if (!reasons.length) return null;
  return { protein, carbs, fat, reasons, sessions: { today: t.labels, tomorrow: n.labels } };
}

/** Classify a free-text session (calendar title + description). */
export function classifySession(text: string): { kind: "run" | "strength" | "other"; titledLong: boolean } {
  const s = text.toLowerCase();
  const strength = /\b(strength|lift(ing)?|weights?|gym|upper body|lower body|leg day|legs|push day|pull day|full body|squat|deadlift|bench|crossfit|conditioning)\b/.test(s);
  const run = /\b(run|running|jog|tempo|intervals?|fartlek|strides|hill repeats?|hills|progression|parkrun|recovery run|easy run|long run|race|5k|10k|half marathon|marathon|track)\b/.test(s);
  if (run) return { kind: "run", titledLong: /\blong run\b/.test(s) };
  if (strength) return { kind: "strength", titledLong: false };
  return { kind: "other", titledLong: false };
}

/** A run counts as long at ≥ 75 minutes or ≥ 16 km, or when titled "long run". */
export function isLongRun(r: { titledLong?: boolean; distanceKm?: number | null; durationMin?: number | null }): boolean {
  return Boolean(r.titledLong) || (r.distanceKm ?? 0) >= 16 || (r.durationMin ?? 0) >= 75;
}
