/**
 * Deterministic nutrition target estimation (no AI).
 * Mifflin–St Jeor BMR × activity multiplier, with conservative goal adjustments.
 * Results are estimates, not medical advice.
 */

export type Sex = "male" | "female";
export type ActivityLevel = "sedentary" | "light" | "moderate" | "very" | "extreme";
export type Goal = "lose" | "maintain" | "gain_muscle" | "recomp" | "performance" | "custom";

export const ACTIVITY_MULTIPLIER: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  very: 1.725,
  extreme: 1.9,
};

export const ACTIVITY_INFO: Record<ActivityLevel, { label: string; detail: string }> = {
  sedentary: { label: "Sedentary", detail: "Desk job, little intentional exercise" },
  light: { label: "Lightly active", detail: "Light exercise 1–3 days a week" },
  moderate: { label: "Moderately active", detail: "Exercise 3–5 days a week" },
  very: { label: "Very active", detail: "Hard training 6–7 days a week" },
  extreme: { label: "Extremely active", detail: "Physical job plus hard training" },
};

export const GOAL_INFO: Record<Goal, { label: string; detail: string }> = {
  lose: { label: "Lose weight", detail: "Gradual, sustainable fat loss" },
  maintain: { label: "Maintain weight", detail: "Stay where you are" },
  gain_muscle: { label: "Gain muscle", detail: "Lean surplus with high protein" },
  recomp: { label: "Body recomposition", detail: "Lose fat, build muscle" },
  performance: { label: "Athletic performance", detail: "Energy for training and recovery" },
  custom: { label: "Custom goals", detail: "Set your own targets" },
};

export interface TargetInputs {
  sex: Sex | null;
  ageYears: number | null;
  heightCm: number | null;
  weightKg: number | null;
  activity: ActivityLevel | null;
  goal: Goal;
  /** Desired rate of change in kg/week (absolute value). */
  rateKgPerWeek?: number | null;
  proteinPriority?: "standard" | "high";
}

export interface Targets {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  water_ml: number;
}

export interface TargetResult {
  ok: true;
  bmr: number;
  tdee: number;
  targets: Targets;
  notes: string[];
}

export interface TargetFailure {
  ok: false;
  reason: string;
}

export const MIN_AGE_FOR_AUTO_TARGETS = 18;
const KCAL_PER_KG = 7700;

export function ageFromBirthDate(birthDate: string, today = new Date()): number {
  const b = new Date(birthDate + "T00:00:00Z");
  let age = today.getUTCFullYear() - b.getUTCFullYear();
  const m = today.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && today.getUTCDate() < b.getUTCDate())) age--;
  return age;
}

export function mifflinStJeor(sex: Sex, weightKg: number, heightCm: number, age: number): number {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  return sex === "male" ? base + 5 : base - 161;
}

export function calculateTargets(i: TargetInputs): TargetResult | TargetFailure {
  if (!i.sex || !i.ageYears || !i.heightCm || !i.weightKg || !i.activity) {
    return { ok: false, reason: "missing_inputs" };
  }
  if (i.ageYears < MIN_AGE_FOR_AUTO_TARGETS) {
    return { ok: false, reason: "under_18" };
  }
  if (i.ageYears > 110 || i.heightCm < 100 || i.heightCm > 250 || i.weightKg < 30 || i.weightKg > 350) {
    return { ok: false, reason: "out_of_range" };
  }

  const notes: string[] = [];
  const bmr = mifflinStJeor(i.sex, i.weightKg, i.heightCm, i.ageYears);
  const tdee = bmr * ACTIVITY_MULTIPLIER[i.activity];

  // Conservative goal adjustment
  let adjustment = 0;
  const rate = Math.abs(i.rateKgPerWeek ?? 0);
  switch (i.goal) {
    case "lose": {
      // Cap the rate at 1% body weight/week and 0.9 kg/week; cap deficit at 25% of TDEE.
      const r = Math.min(rate || 0.45, 0.009 * i.weightKg, 0.9);
      adjustment = -Math.min((r * KCAL_PER_KG) / 7, tdee * 0.25);
      break;
    }
    case "gain_muscle": {
      const r = Math.min(rate || 0.25, 0.5);
      adjustment = Math.min((r * KCAL_PER_KG) / 7, tdee * 0.15);
      break;
    }
    case "recomp":
      adjustment = -tdee * 0.05;
      break;
    case "performance":
      adjustment = tdee * 0.05;
      break;
    default:
      adjustment = 0;
  }

  const floor = i.sex === "male" ? 1500 : 1200;
  let calories = tdee + adjustment;
  if (calories < floor) {
    calories = Math.min(floor, tdee);
    notes.push("Calories were raised to a safer minimum. Consider a slower rate of change.");
  }
  calories = Math.round(calories / 10) * 10;

  // Protein (g/kg body weight)
  const proteinPerKg: Record<Goal, number> = {
    lose: 1.8,
    maintain: 1.4,
    gain_muscle: 1.8,
    recomp: 2.0,
    performance: 1.6,
    custom: 1.6,
  };
  let pPerKg = proteinPerKg[i.goal];
  if (i.proteinPriority === "high") pPerKg = Math.min(pPerKg + 0.3, 2.2);
  let protein = Math.round(i.weightKg * pPerKg);
  // Keep protein within 35% of calories
  protein = Math.min(protein, Math.round((calories * 0.35) / 4));

  // Fat ~28% of calories, at least 0.6 g/kg
  const fat = Math.max(Math.round((calories * 0.28) / 9), Math.round(i.weightKg * 0.6));

  const carbs = Math.max(0, Math.round((calories - protein * 4 - fat * 9) / 4));
  const fiber = Math.round((calories / 1000) * 14);
  const water = Math.round(Math.min(Math.max(i.weightKg * 35, 2000), 4500) / 50) * 50;

  return {
    ok: true,
    bmr: Math.round(bmr),
    tdee: Math.round(tdee),
    targets: { calories, protein_g: protein, carbs_g: carbs, fat_g: fat, fiber_g: fiber, water_ml: water },
    notes,
  };
}

/** Macro grams from calorie target and percentages (P/C/F sum to 100). */
export function macrosFromPercent(calories: number, pPct: number, cPct: number, fPct: number) {
  return {
    protein_g: Math.round((calories * pPct) / 100 / 4),
    carbs_g: Math.round((calories * cPct) / 100 / 4),
    fat_g: Math.round((calories * fPct) / 100 / 9),
  };
}

export function macroPercents(calories: number, p: number, c: number, f: number) {
  const total = p * 4 + c * 4 + f * 9;
  if (total <= 0) return { protein: 0, carbs: 0, fat: 0, macroCalories: 0, diff: -calories };
  return {
    protein: Math.round(((p * 4) / total) * 100),
    carbs: Math.round(((c * 4) / total) * 100),
    fat: Math.round(((f * 9) / total) * 100),
    macroCalories: Math.round(total),
    diff: Math.round(total - calories),
  };
}

/** Recompute macros for a new calorie target, keeping the current macro split. */
export function rescaleMacros(oldCalories: number, newCalories: number, p: number, c: number, f: number) {
  if (oldCalories <= 0) return { protein_g: p, carbs_g: c, fat_g: f };
  const r = newCalories / oldCalories;
  return { protein_g: Math.round(p * r), carbs_g: Math.round(c * r), fat_g: Math.round(f * r) };
}
