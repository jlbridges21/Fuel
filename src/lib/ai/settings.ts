import { z } from "zod";

export const AI_FEATURES = ["photo", "label", "text", "correction", "transcription", "coach", "weekly_summary", "run_coach", "run_plan", "run_adjust", "run_screenshot", "run_weekly", "run_race"] as const;
/** Fuel Run features (for separate cost reporting). */
export const RUN_FEATURES: ReadonlyArray<AiFeature> = ["run_coach", "run_plan", "run_adjust", "run_screenshot", "run_weekly", "run_race"];
export type AiFeature = (typeof AI_FEATURES)[number];
export type UsageFeature = AiFeature | "other";
export type Provider = "anthropic" | "openai";

export const FEATURE_LABEL: Record<UsageFeature, string> = {
  photo: "Photo food scanning",
  label: "Nutrition label scanning",
  text: "Text & voice meal analysis",
  correction: "AI meal corrections",
  transcription: "Voice transcription",
  coach: "AI nutrition coach",
  weekly_summary: "Weekly summaries",
  run_coach: "Fuel Run — Running Coach Chat",
  run_plan: "Fuel Run — Training Plan Personalization",
  run_adjust: "Fuel Run — Training Plan Adjustment",
  run_screenshot: "Fuel Run — Workout Screenshot Analysis",
  run_weekly: "Fuel Run — Weekly Training Review",
  run_race: "Fuel Run — Race Preparation Guidance",
  other: "Other",
};

/**
 * Models the integration layer supports, with capabilities. Only these can be
 * selected in the admin dashboard.
 */
export const SUPPORTED_MODELS: Array<{
  provider: Provider;
  model: string;
  label: string;
  vision: boolean;
  text: boolean;
  transcription: boolean;
  /** Anthropic: whether `thinking: {type: "disabled"}` is accepted. */
  canDisableThinking?: boolean;
}> = [
  { provider: "anthropic", model: "claude-haiku-5-5", label: "Claude Haiku 5.5 (lowest cost)", vision: true, text: true, transcription: false, canDisableThinking: true },
  { provider: "anthropic", model: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 (higher accuracy, ~20× cost)", vision: true, text: true, transcription: false, canDisableThinking: false },
  { provider: "anthropic", model: "claude-opus-5-5", label: "Claude Opus 5.5 (premium, ~40× cost)", vision: true, text: true, transcription: false, canDisableThinking: false },
  { provider: "openai", model: "gpt-5-nano", label: "GPT-5 nano", vision: true, text: true, transcription: false },
  { provider: "openai", model: "gpt-5-mini", label: "GPT-5 mini", vision: true, text: true, transcription: false },
  { provider: "openai", model: "gpt-4o-mini-transcribe", label: "GPT-4o mini Transcribe", vision: false, text: false, transcription: true },
];

const modelRef = z.object({
  provider: z.enum(["anthropic", "openai"]),
  model: z.string().min(1).max(80),
  maxOutputTokens: z.number().int().min(100).max(16000),
});
export type ModelRef = z.infer<typeof modelRef>;

export const appSettingsSchema = z.object({
  models: z.object({
    photo: modelRef,
    label: modelRef,
    text: modelRef,
    correction: modelRef,
    transcription: modelRef,
    coach: modelRef,
    weekly_summary: modelRef,
    run_coach: modelRef,
    run_plan: modelRef,
    run_adjust: modelRef,
    run_screenshot: modelRef,
    run_weekly: modelRef,
    run_race: modelRef,
  }),
  features: z.object({
    photo: z.boolean(),
    label: z.boolean(),
    text: z.boolean(),
    correction: z.boolean(),
    transcription: z.boolean(),
    coach: z.boolean(),
    weekly_summary: z.boolean(),
    run_coach: z.boolean(),
    run_plan: z.boolean(),
    run_adjust: z.boolean(),
    run_screenshot: z.boolean(),
    run_weekly: z.boolean(),
    run_race: z.boolean(),
  }),
  budget: z.object({
    monthlyUsd: z.number().min(0).max(1000),
    warnPct1: z.number().min(1).max(100),
    warnPct2: z.number().min(1).max(100),
    hardLimit: z.boolean(),
    /** Above this share of budget, non-essential AI (coach, summaries) pauses. */
    essentialOnlyPct: z.number().min(1).max(100),
  }),
  limits: z.object({
    perMinute: z.number().int().min(1).max(100),
    perHour: z.number().int().min(1).max(1000),
    maxPhotos: z.number().int().min(1).max(4),
    maxRecordingSeconds: z.number().int().min(10).max(120),
    coachHistoryMessages: z.number().int().min(2).max(20),
    /** Fuel Run: screenshots per workout upload */
    maxScreenshots: z.number().int().min(1).max(4).default(3),
    /** Fuel Run: AI coach + plan explanation requests per user per day */
    runAiPerDay: z.number().int().min(1).max(200).default(30),
  }),
});
export type AppSettings = z.infer<typeof appSettingsSchema>;

function envModel(name: string, fallback: string): string {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : fallback;
}

function providerFor(model: string): Provider {
  return SUPPORTED_MODELS.find((m) => m.model === model)?.provider ?? (model.startsWith("gpt") ? "openai" : "anthropic");
}

export function defaultSettings(): AppSettings {
  const anthropicAvailable = Boolean(process.env.ANTHROPIC_API_KEY);
  const openaiAvailable = Boolean(process.env.OPENAI_API_KEY);
  const preferred = process.env.AI_DEFAULT_PROVIDER === "openai" || (!anthropicAvailable && openaiAvailable) ? "openai" : "anthropic";
  const cheapText = preferred === "openai" ? "gpt-5-nano" : "claude-haiku-5-5";
  const cheapVision = preferred === "openai" ? "gpt-5-mini" : "claude-haiku-5-5";
  const mk = (envName: string, fallback: string, maxOutputTokens: number): ModelRef => {
    const model = envModel(envName, fallback);
    return { provider: providerFor(model), model, maxOutputTokens };
  };
  const budget = Number(process.env.MONTHLY_AI_BUDGET_USD ?? 2);
  return {
    models: {
      photo: mk("AI_FOOD_ANALYSIS_MODEL", cheapVision, 3000),
      label: mk("AI_NUTRITION_LABEL_MODEL", cheapVision, 1500),
      text: mk("AI_TEXT_ANALYSIS_MODEL", cheapText, 3000),
      correction: mk("AI_CORRECTION_MODEL", cheapText, 3000),
      coach: mk("AI_COACH_MODEL", cheapText, 2500),
      weekly_summary: mk("AI_WEEKLY_SUMMARY_MODEL", cheapText, 600),
      run_coach: mk("AI_RUN_COACH_MODEL", cheapText, 900),
      run_plan: mk("AI_RUN_PLAN_MODEL", cheapText, 700),
      run_adjust: mk("AI_RUN_ADJUST_MODEL", cheapText, 500),
      run_screenshot: mk("AI_RUN_SCREENSHOT_MODEL", cheapVision, 1500),
      run_weekly: mk("AI_RUN_WEEKLY_MODEL", cheapText, 500),
      run_race: mk("AI_RUN_RACE_MODEL", cheapText, 700),
      transcription: mk("AI_TRANSCRIPTION_MODEL", "gpt-4o-mini-transcribe", 1000),
    },
    features: {
      photo: true,
      label: true,
      text: true,
      correction: true,
      transcription: true,
      coach: true,
      weekly_summary: true,
      run_coach: true,
      run_plan: true,
      run_adjust: true,
      run_screenshot: true,
      run_weekly: true,
      run_race: true,
    },
    budget: {
      monthlyUsd: Number.isFinite(budget) && budget > 0 ? budget : 2,
      warnPct1: 75,
      warnPct2: 90,
      hardLimit: true,
      essentialOnlyPct: 90,
    },
    limits: {
      perMinute: 8,
      perHour: 60,
      maxPhotos: 3,
      maxRecordingSeconds: 60,
      coachHistoryMessages: 8,
      maxScreenshots: 3,
      runAiPerDay: 30,
    },
  };
}

/** Deep-merge stored overrides onto defaults, then validate. */
export function mergeSettings(stored: unknown): AppSettings {
  const base = defaultSettings();
  if (!stored || typeof stored !== "object") return base;
  const s = stored as Partial<Record<keyof AppSettings, Record<string, unknown>>>;
  const merged = {
    models: { ...base.models, ...(s.models ?? {}) },
    features: { ...base.features, ...(s.features ?? {}) },
    budget: { ...base.budget, ...(s.budget ?? {}) },
    limits: { ...base.limits, ...(s.limits ?? {}) },
  };
  const parsed = appSettingsSchema.safeParse(merged);
  return parsed.success ? parsed.data : base;
}
