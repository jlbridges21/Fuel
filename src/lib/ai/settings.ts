import { z } from "zod";

export const AI_FEATURES = ["photo", "label", "text", "correction", "transcription", "coach", "weekly_summary", "run_screenshot"] as const;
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
  run_screenshot: "Workout Screenshot Analysis",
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

const versionOrBlank = z.string().trim().regex(/^(\d{1,4}(\.\d{1,4}){0,2})?$/, "Use a version like 1.2.0, or leave it blank.");

export const appSettingsSchema = z.object({
  models: z.object({
    photo: modelRef,
    label: modelRef,
    text: modelRef,
    correction: modelRef,
    transcription: modelRef,
    coach: modelRef,
    weekly_summary: modelRef,
    run_screenshot: modelRef,
  }),
  features: z.object({
    photo: z.boolean(),
    label: z.boolean(),
    text: z.boolean(),
    correction: z.boolean(),
    transcription: z.boolean(),
    coach: z.boolean(),
    weekly_summary: z.boolean(),
    run_screenshot: z.boolean(),
  }),
  budget: z.object({
    /** Hard limit: what each person's AI use may cost per UTC calendar month. */
    perUserMonthlyUsd: z.number().min(0).max(100),
    /** Warning only: admins are alerted when everyone's AI use together passes this. Never blocks anyone. */
    totalAlertUsd: z.number().min(1).max(100_000),
  }),
  /** iPhone app versions, e.g. "1.2.0". Blank = no requirement. */
  app: z.object({ minVersion: versionOrBlank, recommendedVersion: versionOrBlank }),
  limits: z.object({
    perMinute: z.number().int().min(1).max(100),
    perHour: z.number().int().min(1).max(1000),
    maxPhotos: z.number().int().min(1).max(4),
    maxRecordingSeconds: z.number().int().min(10).max(120),
    coachHistoryMessages: z.number().int().min(2).max(20),
    /** Log workout: screenshots per upload */
    maxScreenshots: z.number().int().min(1).max(4).default(3),
    /** Log workout: screenshot reads per user per day */
    runAiPerDay: z.number().int().min(1).max(200).default(30),
  }),
});
export type AppSettings = z.infer<typeof appSettingsSchema>;

function envModel(name: string, fallback: string): string {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : fallback;
}

function envUsd(name: string, fallback: number, max: number): number {
  const n = Number(process.env[name]?.trim() || NaN);
  return Number.isFinite(n) && n > 0 && n <= max ? n : fallback;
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
  return {
    models: {
      photo: mk("AI_FOOD_ANALYSIS_MODEL", cheapVision, 3000),
      label: mk("AI_NUTRITION_LABEL_MODEL", cheapVision, 1500),
      text: mk("AI_TEXT_ANALYSIS_MODEL", cheapText, 3000),
      correction: mk("AI_CORRECTION_MODEL", cheapText, 3000),
      coach: mk("AI_COACH_MODEL", cheapText, 2500),
      weekly_summary: mk("AI_WEEKLY_SUMMARY_MODEL", cheapText, 600),
      run_screenshot: mk("AI_RUN_SCREENSHOT_MODEL", cheapVision, 1500),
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
      run_screenshot: true,
    },
    budget: {
      perUserMonthlyUsd: envUsd("AI_BUDGET_PER_USER_USD", 2, 100),
      totalAlertUsd: envUsd("AI_SPEND_ALERT_USD", 25, 100_000),
    },
    app: { minVersion: "", recommendedVersion: "" },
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

/**
 * Budgets saved before December 2026 had one app-wide number (`monthlyUsd`).
 * It must never be read as a per-person limit, so it only carries over as the
 * app-wide warning level, and only when it's higher than the default (the old
 * $2 would warn as soon as two people used the app).
 */
function mergeBudget(base: AppSettings["budget"], stored: Record<string, unknown> | undefined): Record<string, unknown> {
  const s = stored ?? {};
  const legacy = typeof s.monthlyUsd === "number" && Number.isFinite(s.monthlyUsd) ? s.monthlyUsd : 0;
  return {
    perUserMonthlyUsd: s.perUserMonthlyUsd ?? base.perUserMonthlyUsd,
    totalAlertUsd: s.totalAlertUsd ?? Math.max(legacy, base.totalAlertUsd),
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
    budget: mergeBudget(base.budget, s.budget),
    app: { ...base.app, ...(s.app ?? {}) },
    limits: { ...base.limits, ...(s.limits ?? {}) },
  };
  const parsed = appSettingsSchema.safeParse(merged);
  return parsed.success ? parsed.data : base;
}
