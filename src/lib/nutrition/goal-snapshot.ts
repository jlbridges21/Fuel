import { z } from "zod";

/** How many past versions (besides the current one) a user can restore. */
export const GOAL_HISTORY_RESTORABLE = 10;

const dayOverride = z
  .object({
    calories: z.number().min(0).max(10000).optional(),
    protein_g: z.number().min(0).max(1000).optional(),
    carbs_g: z.number().min(0).max(2000).optional(),
    fat_g: z.number().min(0).max(1000).optional(),
  })
  .strict();

/** The targets stored on a nutrition_goals row (everything except dates/ids). */
export const goalTargetsSchema = z.object({
  calories: z.number().min(500).max(10000),
  protein_g: z.number().min(0).max(1000),
  carbs_g: z.number().min(0).max(2000),
  fat_g: z.number().min(0).max(1000),
  fiber_g: z.number().min(0).max(200).nullable(),
  water_ml: z.number().min(0).max(15000).nullable(),
  sugar_max_g: z.number().min(0).max(1000).nullable().optional(),
  sat_fat_max_g: z.number().min(0).max(500).nullable().optional(),
  sodium_max_mg: z.number().min(0).max(20000).nullable().optional(),
  cholesterol_max_mg: z.number().min(0).max(5000).nullable().optional(),
  macro_mode: z.enum(["auto", "grams", "percent"]).default("grams"),
  day_overrides: z.partialRecord(z.enum(["0", "1", "2", "3", "4", "5", "6"]), dayOverride).default({}),
  weekly_budget_enabled: z.boolean().default(false),
  exercise_adjust_enabled: z.boolean().default(false),
});
export type GoalTargets = z.infer<typeof goalTargetsSchema>;

/** Settings that live outside nutrition_goals but belong to the Goals & targets screen. */
export const goalProfileSettingsSchema = z.object({
  goal: z.enum(["lose", "maintain", "gain_muscle", "recomp", "performance", "custom"]).nullable(),
  activity_level: z.enum(["sedentary", "light", "moderate", "very", "extreme"]).nullable(),
  target_weight_kg: z.number().min(20).max(400).nullable(),
  adaptive_recommendations: z.boolean(),
});
export type GoalProfileSettings = z.infer<typeof goalProfileSettingsSchema>;

export const goalSnapshotSchema = goalTargetsSchema.extend({
  goal: goalProfileSettingsSchema.shape.goal.optional().default(null),
  activity_level: goalProfileSettingsSchema.shape.activity_level.optional().default(null),
  target_weight_kg: z.number().nullable().optional().default(null),
  adaptive_recommendations: z.boolean().optional().default(true),
});
export type GoalSnapshot = z.infer<typeof goalSnapshotSchema>;

export type GoalHistoryReason = "saved" | "restored" | "recommendation" | "previous";

export interface GoalHistoryEntry {
  id: string;
  snapshot: GoalSnapshot;
  reason: GoalHistoryReason;
  created_at: string;
}

/** Stable comparison key (ignores key order and numeric-string differences). */
export function snapshotKey(s: GoalSnapshot): string {
  const norm = (v: unknown): unknown => {
    if (v === undefined || v === null || v === "") return null;
    if (typeof v === "number" || (typeof v === "string" && v !== "" && !Number.isNaN(Number(v)) && /^-?[\d.]+$/.test(v))) return Math.round(Number(v) * 10) / 10;
    if (Array.isArray(v)) return v.map(norm);
    if (typeof v === "object") {
      const entries = Object.entries(v as Record<string, unknown>)
        .map(([k, x]) => [k, norm(x)] as const)
        .filter(([, x]) => x !== null && !(typeof x === "object" && Object.keys(x as object).length === 0))
        .sort(([a], [b]) => a.localeCompare(b));
      return Object.fromEntries(entries);
    }
    return v;
  };
  return JSON.stringify(norm(s));
}
