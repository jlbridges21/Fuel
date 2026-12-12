/**
 * "Change goal" recommendations: daily calories, protein, carbs, fat, fiber and
 * water from a handful of easy answers. Deterministic, no AI. Estimates, not
 * medical advice.
 *
 * Method (standard dietetic practice, kept conservative):
 *  - Resting energy: Mifflin–St Jeor.
 *  - Maintenance: resting energy × daily-life factor, plus training — but only
 *    when Point & Eat isn't already adding workout calories day by day (otherwise the
 *    same exercise would be counted twice).
 *  - Fat loss: 0.25 / 0.5 / 0.75 % of body weight per week, never more than 1 %
 *    or a 25 % deficit. Muscle gain: a lean 150–400 kcal surplus.
 *  - Floor: never below the higher of 1,200 (women) / 1,500 (men) kcal and
 *    resting energy — Point & Eat won't recommend aggressively low targets.
 *  - Protein by goal (1.4–2.2 g/kg), using adjusted body weight when BMI ≥ 30.
 *  - Fat ≥ 20 % of calories and ≥ 0.6 g/kg; carbs fill the rest, with at least
 *    3 g/kg for regular runners where the budget allows.
 *  - Fiber 14 g per 1,000 kcal (25–45 g). Water ≈ 33 ml/kg plus training.
 */
import { ACTIVITY_MULTIPLIER, mifflinStJeor, type ActivityLevel, type Sex } from "./targets";

export type PlanGoal = "lose" | "maintain" | "gain_muscle" | "recomp" | "performance";
export type Pace = "gentle" | "steady" | "faster";
export type DailyLife = "sitting" | "some" | "on_feet" | "physical";
export type EatingStyle = "balanced" | "high_protein" | "lower_carb";

export const PLAN_GOALS: Record<PlanGoal, { label: string; detail: string }> = {
  lose: { label: "Lose fat", detail: "Steady, sustainable fat loss" },
  maintain: { label: "Maintain", detail: "Stay where I am" },
  gain_muscle: { label: "Build muscle", detail: "Lean gain with plenty of protein" },
  recomp: { label: "Lose fat & build muscle", detail: "Slow change, high protein" },
  performance: { label: "Power my training", detail: "Energy for running and lifting" },
};

export const PACES: Record<Pace, { label: string; lossPctPerWeek: number; gainKcal: number }> = {
  gentle: { label: "Gentle", lossPctPerWeek: 0.0025, gainKcal: 150 },
  steady: { label: "Steady", lossPctPerWeek: 0.005, gainKcal: 250 },
  faster: { label: "Faster", lossPctPerWeek: 0.0075, gainKcal: 400 },
};

export const DAILY_LIFE: Record<DailyLife, { label: string; detail: string; factor: number }> = {
  sitting: { label: "Mostly sitting", detail: "Desk work, under ~5,000 steps", factor: 1.2 },
  some: { label: "Some walking", detail: "Around 5,000–8,000 steps", factor: 1.375 },
  on_feet: { label: "On my feet a lot", detail: "Teacher, nurse, retail · 8,000+ steps", factor: 1.5 },
  physical: { label: "Physical work", detail: "Construction, labor, very active job", factor: 1.7 },
};

export const EATING_STYLES: Record<EatingStyle, { label: string; detail: string }> = {
  balanced: { label: "Balanced", detail: "A mix of everything" },
  high_protein: { label: "Higher protein", detail: "More protein, fewer carbs" },
  lower_carb: { label: "Lower carb", detail: "Fewer carbs, more fat" },
};

export interface PlanAnswers {
  goal: PlanGoal;
  weightKg: number;
  targetWeightKg?: number | null;
  pace?: Pace;
  dailyLife: DailyLife;
  runDaysPerWeek: number;
  /** Lifting weekdays, 0 = Sunday. */
  liftDays: number[];
  eatingStyle: EatingStyle;
}

export interface PlanProfile {
  sex: Sex;
  ageYears: number;
  heightCm: number;
}

export interface PlanTargets {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  water_ml: number;
}

export interface PlanResult {
  ok: true;
  bmr: number;
  maintenance: number;
  floor: number;
  targets: PlanTargets;
  /** Expected change in kg per week (negative = loss). */
  kgPerWeek: number;
  weeksToGoal: number | null;
  /** Closest legacy activity level, stored on the health profile. */
  activityLevel: ActivityLevel;
  /** Rate stored on the health profile (absolute kg/week), or null. */
  rateKgPerWeek: number | null;
  reasons: string[];
  /** The target was raised to the safe minimum. */
  raisedToFloor: boolean;
}

export type PlanFailure = { ok: false; reason: "missing_profile" | "under_18" | "out_of_range" };

const KCAL_PER_KG = 7700;
const r10 = (n: number) => Math.round(n / 10) * 10;
const r50 = (n: number) => Math.round(n / 50) * 50;

/** Lowest calorie target Point & Eat will recommend for this person. */
export function calorieFloor(sex: Sex | null | undefined, bmr?: number | null): number {
  const bySex = sex === "female" ? 1200 : 1500;
  return Math.round(Math.max(bySex, bmr && Number.isFinite(bmr) ? bmr : 0) / 10) * 10;
}

/** Weight used for protein: adjusted body weight when BMI ≥ 30 (avoids excessive protein targets). */
export function proteinReferenceKg(weightKg: number, heightCm: number): number {
  const m = heightCm / 100;
  const bmi = weightKg / (m * m);
  if (bmi < 30) return weightKg;
  const atBmi25 = 25 * m * m;
  return atBmi25 + 0.4 * (weightKg - atBmi25);
}

const PROTEIN_G_PER_KG: Record<PlanGoal, { base: number; high: number }> = {
  lose: { base: 1.8, high: 2.2 },
  maintain: { base: 1.4, high: 1.8 },
  gain_muscle: { base: 1.8, high: 2.2 },
  recomp: { base: 2.0, high: 2.2 },
  performance: { base: 1.6, high: 2.0 },
};

function activityLevelFor(factor: number): ActivityLevel {
  const levels = Object.entries(ACTIVITY_MULTIPLIER) as Array<[ActivityLevel, number]>;
  return levels.reduce((best, cur) => (Math.abs(cur[1] - factor) < Math.abs(best[1] - factor) ? cur : best))[0];
}

export function recommendPlan(a: PlanAnswers, p: Partial<PlanProfile>, opts: { workoutsAddedDaily: boolean }): PlanResult | PlanFailure {
  if (!p.sex || !p.ageYears || !p.heightCm || !a.weightKg) return { ok: false, reason: "missing_profile" };
  if (p.ageYears < 18) return { ok: false, reason: "under_18" };
  if (p.heightCm < 120 || p.heightCm > 230 || a.weightKg < 35 || a.weightKg > 300) return { ok: false, reason: "out_of_range" };

  const reasons: string[] = [];
  const kg = a.weightKg;
  const runDays = Math.max(0, Math.min(7, Math.round(a.runDaysPerWeek)));
  const liftDays = [...new Set(a.liftDays.filter((d) => d >= 0 && d <= 6))];
  const sessions = runDays + liftDays.length;
  const bmr = mifflinStJeor(p.sex, kg, p.heightCm, p.ageYears);

  // Daily life, plus training unless workouts are already added day by day.
  const lifeFactor = DAILY_LIFE[a.dailyLife].factor;
  const trainingFactor = opts.workoutsAddedDaily ? 0 : Math.min(0.5, runDays * 0.08 + liftDays.length * 0.06);
  const factor = lifeFactor + trainingFactor;
  const maintenance = bmr * factor;
  if (opts.workoutsAddedDaily && sessions > 0) reasons.push("Your workouts aren't built into this number — Point & Eat adds them each day from your watch or logged workouts, so nothing is counted twice.");

  const floor = Math.min(calorieFloor(p.sex, bmr), r10(maintenance));
  let calories = maintenance;
  let kgPerWeek = 0;
  const pace = a.pace ?? "steady";
  const target = a.targetWeightKg && a.targetWeightKg > 30 ? a.targetWeightKg : null;

  if (a.goal === "lose") {
    const rate = Math.min(PACES[pace].lossPctPerWeek * kg, 0.01 * kg, 0.9);
    const deficit = Math.min((rate * KCAL_PER_KG) / 7, maintenance * 0.25);
    calories = maintenance - deficit;
    kgPerWeek = -((deficit * 7) / KCAL_PER_KG);
    reasons.push(`About ${Math.round(deficit / 10) * 10} cal below maintenance for steady fat loss.`);
  } else if (a.goal === "gain_muscle") {
    const surplus = Math.min(PACES[pace].gainKcal, maintenance * 0.15);
    calories = maintenance + surplus;
    kgPerWeek = (surplus * 7) / KCAL_PER_KG;
    reasons.push(`A lean surplus of about ${Math.round(surplus / 10) * 10} cal to support muscle gain without much extra fat.`);
  } else if (a.goal === "recomp") {
    const deficit = Math.min(maintenance * 0.1, 300);
    calories = maintenance - deficit;
    kgPerWeek = -((deficit * 7) / KCAL_PER_KG);
    reasons.push("A small deficit with high protein: slow fat loss while keeping or building muscle.");
  } else if (a.goal === "performance") {
    reasons.push("Set at maintenance so you have the energy to train and recover.");
  } else {
    reasons.push("Set at your estimated maintenance.");
  }

  let raisedToFloor = false;
  if (calories < floor) {
    calories = floor;
    raisedToFloor = true;
    kgPerWeek = Math.min(0, ((calories - maintenance) * 7) / KCAL_PER_KG);
    reasons.push(`Kept at a safe minimum of ${floor.toLocaleString("en-US")} cal so you get enough protein and nutrients.`);
  }
  calories = r10(calories);

  // Protein
  const refKg = proteinReferenceKg(kg, p.heightCm);
  const pTable = PROTEIN_G_PER_KG[a.goal];
  let gPerKg = a.eatingStyle === "high_protein" ? pTable.high : pTable.base;
  if (liftDays.length >= 2) gPerKg = Math.max(gPerKg, 1.6);
  let protein = Math.round(Math.min(refKg * gPerKg, refKg * 2.4, (calories * 0.35) / 4));
  if (refKg !== kg) reasons.push("Protein is based on an adjusted body weight, which is more accurate at higher body weights.");

  // Fat
  const fatPct = a.eatingStyle === "lower_carb" ? 0.4 : 0.28;
  const fatMin = Math.max(0.6 * refKg, (calories * 0.2) / 9);
  let fat = Math.max((calories * fatPct) / 9, fatMin);

  // Carbs fill the rest
  let carbs = (calories - protein * 4 - fat * 9) / 4;
  const carbMin = runDays >= 3 && a.eatingStyle !== "lower_carb" ? 3 * kg : 100;
  if (carbs < carbMin) {
    // Take it from fat first (down to its minimum), then protein (down to 1.4 g/kg).
    const fromFat = Math.min(fat - fatMin, ((carbMin - carbs) * 4) / 9);
    fat -= fromFat;
    carbs += (fromFat * 9) / 4;
    if (carbs < carbMin) {
      const fromProtein = Math.min(protein - 1.4 * refKg, carbMin - carbs);
      if (fromProtein > 0) {
        protein -= fromProtein;
        carbs += fromProtein;
      }
    }
    if (runDays >= 3) reasons.push("Enough carbs for regular running.");
  }
  protein = Math.round(protein);
  fat = Math.round(fat);
  carbs = Math.max(0, Math.round((calories - protein * 4 - fat * 9) / 4));

  const fiber = Math.round(Math.min(45, Math.max(25, (calories / 1000) * 14)));
  const water = r50(Math.min(5000, Math.max(2000, kg * 33 + (sessions * 500) / 7)));

  const weeksToGoal = target && kgPerWeek !== 0 && Math.sign(target - kg) === Math.sign(kgPerWeek) ? Math.ceil(Math.abs(target - kg) / Math.abs(kgPerWeek)) : null;

  return {
    ok: true,
    bmr: Math.round(bmr),
    maintenance: r10(maintenance),
    floor,
    targets: { calories, protein_g: protein, carbs_g: carbs, fat_g: fat, fiber_g: fiber, water_ml: water },
    kgPerWeek: Math.round(kgPerWeek * 100) / 100,
    weeksToGoal,
    activityLevel: activityLevelFor(opts.workoutsAddedDaily ? lifeFactor + Math.min(0.5, runDays * 0.08 + liftDays.length * 0.06) : factor),
    rateKgPerWeek: kgPerWeek === 0 ? null : Math.min(1, Math.round(Math.abs(kgPerWeek) * 100) / 100),
    reasons,
    raisedToFloor,
  };
}
