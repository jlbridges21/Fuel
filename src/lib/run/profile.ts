/**
 * Runner profile shapes and onboarding validation (shared by client and server).
 */
import { z } from "zod";
import { GOAL_TYPES } from "./catalog";

export const weekday = z.number().int().min(1).max(7);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const preset = z.enum(["conservative", "recommended", "challenging"]);

export const baselineSchema = z.object({
  runsPerWeek: z.number().int().min(0).max(14),
  weeklyKm: z.number().min(0).max(400),
  peakWeeklyKm: z.number().min(0).max(500).nullable().optional(),
  consistentWeeks: z.number().int().min(0).max(520).nullable().optional(),
  weeksOff: z.number().int().min(0).max(520).nullable().optional(),
  longestKm: z.number().min(0).max(400),
  longestDate: isoDate.nullable().optional(),
  longestMin: z.number().min(0).max(3000).nullable().optional(),
  longestFeel: z.enum(["easy", "moderate", "hard", "very_hard"]).nullable().optional(),
  easyPace: z.number().min(150).max(1500).nullable().optional(),
  easyHr: z.number().int().min(60).max(220).nullable().optional(),
  runWalk: z.boolean().optional(),
  conversational: z.enum(["yes", "mostly", "no", "unsure"]).nullable().optional(),
  fromActivity: z.boolean().optional(),
});
export type Baseline = z.infer<typeof baselineSchema>;

export const availabilitySchema = z.object({
  days: z.array(weekday).min(2).max(7),
  longRunDay: weekday.nullable().optional(),
  maxWeekdayMin: z.number().int().min(15).max(600).nullable().optional(),
  maxWeekendMin: z.number().int().min(15).max(900).nullable().optional(),
  limitedDays: z.array(weekday).max(7).optional(),
  environments: z.array(z.enum(["outdoor", "treadmill", "track", "mixed", "road", "trail"])).max(6).optional(),
});
export type Availability = z.infer<typeof availabilitySchema>;

export const preferencesSchema = z.object({
  volume: preset.default("recommended"),
  intensity: preset.default("recommended"),
  paceBias: preset.default("recommended"),
  method: z.enum(["pace", "hr", "effort", "combined"]).default("pace"),
  autoAdjust: z.boolean().default(true),
  weeklySummary: z.boolean().default(true),
  nutritionLink: z.boolean().default(true),
  treadmillDefault: z.boolean().default(false),
  prefersTime: z.boolean().default(false),
  durationWeeks: z.number().int().min(3).max(52).nullable().optional(),
});
export type RunPreferences = z.infer<typeof preferencesSchema>;

export const heartRateSchema = z.object({
  method: z.enum(["max", "hrr", "lthr", "custom"]).nullable().optional(),
  resting: z.number().int().min(25).max(120).nullable().optional(),
  max: z.number().int().min(120).max(230).nullable().optional(),
  maxMeasured: z.boolean().optional(),
  threshold: z.number().int().min(100).max(220).nullable().optional(),
  custom: z.array(z.number().int().min(60).max(230)).length(5).nullable().optional(),
});

export const healthNotesSchema = z.object({
  pain: z.enum(["none", "mild", "affecting", "skip"]).default("none"),
  recentInjury: z.boolean().default(false),
  returning: z.boolean().default(false),
  cleared: z.enum(["yes", "no", "na", "skip"]).default("na"),
  avoid: z.array(z.enum(["hills", "speed", "knee", "back", "achilles", "hamstring", "shoulder", "wrist", "balance", "squats", "lunges"])).max(11).default([]),
  notes: z.string().max(500).nullable().optional(),
});
export type HealthNotes = z.infer<typeof healthNotesSchema>;

export const strengthSchema = z.object({
  mode: z.enum(["fuel", "own", "combined", "none"]).default("none"),
  current: z.number().int().min(0).max(7).default(0),
  sessions: z.number().int().min(0).max(3).default(0),
  minutes: z.number().int().min(15).max(90).default(30),
  location: z.enum(["home", "gym"]).default("home"),
  equipment: z.array(z.enum(["none", "dumbbells", "bands", "kettlebell", "barbell", "bench", "box", "machines", "pullup_bar"])).max(9).default(["none"]),
  placement: z.enum(["separate", "combined"]).default("separate"),
  level: z.number().int().min(1).max(3).default(1),
  mobility: z.boolean().default(false),
  warmups: z.boolean().default(true),
  cooldowns: z.boolean().default(true),
});
export type StrengthSettings = z.infer<typeof strengthSchema>;

export const benchmarkInput = z.object({
  distance_km: z.number().positive().max(100),
  duration_s: z.number().positive().max(200000),
  performed_on: isoDate,
  effort: z.enum(["race", "time_trial", "hard", "training"]),
  label: z.string().max(80).nullable().optional(),
});

export const raceInput = z.object({
  name: z.string().trim().min(1).max(100),
  race_date: isoDate,
  distance_km: z.number().positive().max(400),
  distance_key: z.string().max(20).nullable().optional(),
  priority: z.enum(["A", "B", "C"]).default("A"),
  race_effort: z.enum(["race", "controlled", "training"]).default("race"),
  target_time_s: z.number().positive().max(400000).nullable().optional(),
  terrain: z.enum(["road", "trail", "track", "mixed", "treadmill"]).nullable().optional(),
  elevation_gain_m: z.number().min(0).max(20000).nullable().optional(),
  location: z.string().max(120).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

export const onboardingSchema = z.object({
  goal: z.enum(GOAL_TYPES),
  maintainVariant: z.enum(["maintain", "base", "offseason"]).optional(),
  race: raceInput.nullable().optional(),
  custom: z.object({ name: z.string().max(100).nullable().optional(), distanceKm: z.number().positive().max(400).nullable().optional(), durationMin: z.number().positive().max(3000).nullable().optional(), date: isoDate.nullable().optional() }).nullable().optional(),
  experience: z.enum(["never", "recent", "months", "years", "experienced", "competitive"]),
  baseline: baselineSchema,
  benchmarks: z.array(benchmarkInput).max(6).default([]),
  targetChoice: z.enum(["finish", "conservative", "recommended", "ambitious", "custom"]).default("recommended"),
  availability: availabilitySchema,
  preferences: preferencesSchema,
  heartRate: heartRateSchema.default({}),
  health: healthNotesSchema,
  strength: strengthSchema,
  secondaryRaces: z.array(raceInput).max(6).default([]),
  unavailable: z.array(z.object({ start: isoDate, end: isoDate, label: z.string().max(60).nullable().optional() })).max(12).default([]),
  startDate: isoDate.nullable().optional(),
  abilityOverride: z.enum(["new", "developing", "recreational", "intermediate", "advanced", "competitive"]).nullable().optional(),
});
export type OnboardingInput = z.infer<typeof onboardingSchema>;

export interface RunnerProfileRow {
  user_id: string;
  onboarding_status: "not_started" | "in_progress" | "completed";
  onboarding: { step?: number; answers?: Partial<OnboardingInput> };
  experience: string | null;
  ability: string | null;
  assessment: { reasons?: string[]; score?: number; returning?: boolean; corrected?: boolean };
  baseline: Partial<Baseline>;
  availability: Partial<Availability>;
  preferences: Partial<RunPreferences>;
  heart_rate: z.infer<typeof heartRateSchema>;
  health_notes: Partial<HealthNotes>;
  strength: Partial<StrengthSettings>;
  fitness: { index?: number | null; confidence?: string; note?: string; updated_at?: string; previousIndex?: number | null };
  ai_coaching: boolean;
}

export const DEFAULT_PREFS: RunPreferences = preferencesSchema.parse({});
export const prefsOf = (r: Pick<RunnerProfileRow, "preferences"> | null | undefined): RunPreferences => ({ ...DEFAULT_PREFS, ...(r?.preferences ?? {}) });

export const WEEKDAYS = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const WEEKDAYS_LONG = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
