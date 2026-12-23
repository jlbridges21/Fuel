import "server-only";
import { randomUUID } from "crypto";
import type { z } from "zod";
import { logAppError } from "../api";
import { aiLimitMessage } from "../ai-limit-text";
import { AI_CONSENT_REQUIRED_MESSAGE, aiConsent } from "../consent";
import { integrations, serverEnv } from "../env";
import { trackPaywallViewed, trackScanCompleted } from "../events";
import { scanAllowance, SCAN_FEATURES } from "../plans";
import { createAdminClient } from "../supabase/server";
import { mockGenerate } from "./mock";
import { computeCost, estimateCost, FALLBACK_PRICE, priceFor, type PriceRow } from "./pricing";
import { AI_DEADLINE_MS, AiProviderError, generate, transcribe, type ChatTurn, type ImageInput, type ProviderUsage } from "./providers";
import { mergeSettings, type AiFeature, type AppSettings } from "./settings";
import { toProviderJsonSchema } from "./schemas";
import { trimTruncatedReply } from "./text";

export class AiUnavailableError extends Error {
  constructor(
    public reason: "disabled" | "not_configured" | "budget" | "consent" | "rate_limited" | "provider" | "invalid_output" | "refusal" | "trial_ended",
    message: string,
  ) {
    super(message);
  }
}

let settingsCache: { at: number; value: AppSettings } | null = null;
let pricingCache: { at: number; rows: PriceRow[] } | null = null;

export async function loadSettings(force = false): Promise<AppSettings> {
  if (!force && settingsCache && Date.now() - settingsCache.at < 30_000) return settingsCache.value;
  const { data } = await createAdminClient().from("app_settings").select("settings").eq("id", 1).maybeSingle();
  const value = mergeSettings(data?.settings);
  settingsCache = { at: Date.now(), value };
  return value;
}

export function invalidateSettingsCache() {
  settingsCache = null;
  pricingCache = null;
}

export async function loadPricing(): Promise<PriceRow[]> {
  if (pricingCache && Date.now() - pricingCache.at < 60_000) return pricingCache.rows;
  const { data } = await createAdminClient().from("ai_model_pricing").select("*");
  const rows = (data ?? []).map((r) => ({
    ...r,
    input_per_mtok: Number(r.input_per_mtok),
    output_per_mtok: Number(r.output_per_mtok),
    cached_input_per_mtok: Number(r.cached_input_per_mtok),
    audio_per_minute: Number(r.audio_per_minute),
  })) as PriceRow[];
  pricingCache = { at: Date.now(), rows };
  return rows;
}

/** What this person's AI use has cost this UTC calendar month, including requests in flight. */
async function userMonthSpend(userId: string): Promise<number> {
  const { data, error } = await createAdminClient().rpc("user_ai_month_spend", { p_user_id: userId });
  if (error) throw new Error(`user_ai_month_spend: ${error.message}`);
  return Number(data ?? 0);
}

/** When everyone's monthly AI allowance starts over: 00:00 UTC on the 1st. */
export function budgetResetsAt(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

/** What AI features this person can use right now (for the UI to hide/disable gracefully). */
export async function aiAvailability(userId: string) {
  const [settings, spent, consent] = await Promise.all([loadSettings(), userMonthSpend(userId), aiConsent(userId)]);
  const blockedByBudget = spent >= settings.budget.perUserMonthlyUsd;
  const out: Record<AiFeature, boolean> = {} as Record<AiFeature, boolean>;
  for (const f of Object.keys(settings.features) as AiFeature[]) {
    const ref = settings.models[f];
    const configured = serverEnv.mockAi || (ref.provider === "anthropic" ? integrations.anthropic : integrations.openai);
    out[f] = settings.features[f] && configured && !blockedByBudget;
  }
  return {
    features: out,
    budgetBlocked: blockedByBudget,
    /** Share of this month's AI allowance used, 0 to 1. */
    budgetUsed: settings.budget.perUserMonthlyUsd > 0 ? Math.min(1, spent / settings.budget.perUserMonthlyUsd) : 1,
    budgetResetsAt: budgetResetsAt().toISOString(),
    consent,
    maxPhotos: settings.limits.maxPhotos,
    maxRecordingSeconds: settings.limits.maxRecordingSeconds,
  };
}

interface RunArgs {
  feature: AiFeature;
  userId: string;
  system: string;
  turns: ChatTurn[];
  images?: ImageInput[];
  highDetail?: boolean;
  /** Needs free scans left, though it doesn't use one up. */
  needsScans?: boolean;
  /** The durable scan this request belongs to, so an interrupted one is never counted twice. */
  scanId?: string;
}

interface Reservation {
  logId: string;
  requestId: string;
  feature: AiFeature;
  userId: string;
  price: PriceRow;
  estimated: number;
  started: number;
}

async function reserve(feature: AiFeature, userId: string, settings: AppSettings, est: { promptChars: number; images: number; audioSeconds?: number }, scanId?: string, countsAsScan = SCAN_FEATURES.includes(feature)): Promise<Reservation> {
  const ref = settings.models[feature];
  if (!settings.features[feature]) throw new AiUnavailableError("disabled", "This AI feature is turned off by the administrator.");
  // Nothing is sent to an AI provider without this person's recorded permission.
  if ((await aiConsent(userId)) !== "granted") throw new AiUnavailableError("consent", AI_CONSENT_REQUIRED_MESSAGE);
  const trialEnded = async (limit: number | null) => {
    await trackPaywallViewed(userId, "trial_ended");
    return new AiUnavailableError("trial_ended", `You've used all ${limit} free scans. You can still log food by searching, scanning barcodes and picking favorites.`);
  };
  let trialLimit: number | null = null;
  if (countsAsScan) {
    const allowance = await scanAllowance(userId);
    if (allowance.remaining !== null && allowance.remaining <= 0) throw await trialEnded(allowance.limit);
    // Only what is counted as a scan can use one up.
    if (SCAN_FEATURES.includes(feature)) trialLimit = allowance.limit;
  }

  if (!serverEnv.mockAi) {
    const configured = ref.provider === "anthropic" ? integrations.anthropic : integrations.openai;
    if (!configured) throw new AiUnavailableError("not_configured", "AI isn't configured yet. You can still log food manually.");
  }

  const pricing = await loadPricing();
  const price = priceFor(pricing, ref.provider, ref.model) ?? FALLBACK_PRICE;
  const estimated = estimateCost(price, { ...est, maxOutputTokens: ref.maxOutputTokens });

  const requestId = randomUUID();
  const args = {
    p_user_id: userId,
    p_request_id: requestId,
    p_feature: feature,
    p_provider: serverEnv.mockAi ? "mock" : ref.provider,
    p_model: serverEnv.mockAi ? "mock" : ref.model,
    p_estimated_cost: serverEnv.mockAi ? 0 : estimated,
    p_user_monthly_budget: settings.budget.perUserMonthlyUsd,
    p_per_minute_limit: settings.limits.perMinute,
    p_per_hour_limit: settings.limits.perHour,
  };
  const rpc = createAdminClient();
  let { data, error } = trialLimit === null ? await rpc.rpc("reserve_user_ai_budget", args) : await rpc.rpc("reserve_scan_ai_budget", { ...args, p_trial_limit: trialLimit });
  // The launch fixes migration hasn't run yet: the check above still applies.
  if (error?.code === "PGRST202") ({ data, error } = await rpc.rpc("reserve_user_ai_budget", args));
  if (error) {
    await logAppError("ai", "Budget reservation failed", { userId, detail: { code: error.code } });
    throw new AiUnavailableError("provider", "AI is temporarily unavailable. Please try again.");
  }
  const r = data as { ok: boolean; reason?: string; id?: string };
  if (!r.ok) {
    if (r.reason === "trial") throw await trialEnded(trialLimit);
    if (r.reason === "rate_limited") throw new AiUnavailableError("rate_limited", "You're going a bit fast. Please wait a minute and try again.");
    throw new AiUnavailableError("budget", aiLimitMessage(budgetResetsAt()));
  }
  if (scanId) await createAdminClient().from("ai_usage_logs").update({ scan_id: scanId }).eq("id", r.id!);
  return { logId: r.id!, requestId, price, estimated, started: Date.now(), feature, userId };
}

async function finalize(res: Reservation, status: "success" | "error", usage: ProviderUsage | null, extra: { images?: number; errorCategory?: string } = {}) {
  // A timed-out request may have been billed even though we never saw its usage.
  const cost = usage ? computeCost(res.price, usage) : extra.errorCategory === "timeout" ? res.estimated : 0;
  await createAdminClient()
    .from("ai_usage_logs")
    .update({
      status,
      input_tokens: usage?.inputTokens ?? null,
      output_tokens: usage?.outputTokens ?? null,
      cached_input_tokens: usage?.cachedInputTokens ?? null,
      audio_seconds: usage?.audioSeconds ?? null,
      image_count: extra.images ?? null,
      estimated_cost_usd: cost,
      pricing_id: res.price.id ?? null,
      pricing_snapshot: {
        input_per_mtok: res.price.input_per_mtok,
        output_per_mtok: res.price.output_per_mtok,
        cached_input_per_mtok: res.price.cached_input_per_mtok,
        audio_per_minute: res.price.audio_per_minute,
        effective_from: res.price.effective_from,
      },
      duration_ms: Date.now() - res.started,
      error_category: extra.errorCategory ?? null,
      completed_at: new Date().toISOString(),
    })
    .eq("id", res.logId);
  if (status === "success" && SCAN_FEATURES.includes(res.feature)) await trackScanCompleted(res.userId, res.feature, res.requestId);
}

/**
 * Run a structured AI request with budget reservation, usage logging,
 * server-side Zod validation and one bounded retry on invalid output.
 */
export async function runStructured<T extends z.ZodType>(
  args: RunArgs & {
    schema: T;
    schemaName: string;
    /** False = the AI answered but found nothing to use. The person isn't charged a free scan for it (the cost still counts toward the budget). */
    useful?: (data: z.infer<T>) => boolean;
  },
): Promise<{ data: z.infer<T>; requestId: string }> {
  const settings = await loadSettings();
  const ref = settings.models[args.feature];
  const jsonSchema = toProviderJsonSchema(args.schema);
  const promptChars = args.system.length + args.turns.reduce((s, t) => s + t.content.length, 0) + JSON.stringify(jsonSchema).length;

  let lastError: AiUnavailableError | null = null;
  const deadline = Date.now() + AI_DEADLINE_MS;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt && deadline - Date.now() < 15_000) break; // not enough time left for another try
    const res = await reserve(args.feature, args.userId, settings, { promptChars, images: args.images?.length ?? 0 }, args.scanId, args.needsScans);
    let usage: ProviderUsage | null = null;
    try {
      const out = serverEnv.mockAi
        ? mockGenerate(args.feature, args.turns)
        : await generate({ ref, system: args.system, turns: args.turns, images: args.images, jsonSchema, schemaName: args.schemaName, highDetail: args.highDetail, deadline });
      usage = out.usage;
      let json: unknown;
      try {
        json = JSON.parse(out.text);
      } catch {
        json = undefined;
      }
      const parsed = args.schema.safeParse(json);
      if (!parsed.success) {
        await finalize(res, "error", usage, { images: args.images?.length, errorCategory: "invalid_output" });
        await logAppError("ai", "Invalid structured output", { userId: args.userId, requestId: res.requestId, detail: { feature: args.feature, model: ref.model } });
        lastError = new AiUnavailableError("invalid_output", "The AI returned an unexpected result. Please try again.");
        continue; // one bounded retry
      }
      if (args.useful && !args.useful(parsed.data)) await finalize(res, "error", usage, { images: args.images?.length, errorCategory: "nothing_found" });
      else await finalize(res, "success", usage, { images: args.images?.length });
      return { data: parsed.data, requestId: res.requestId };
    } catch (e) {
      const pe = e instanceof AiProviderError ? e : new AiProviderError("unknown", "Unexpected AI error");
      const billedUsage = (e as { usage?: ProviderUsage }).usage ?? usage;
      await finalize(res, "error", billedUsage, { images: args.images?.length, errorCategory: pe.category });
      await logAppError("ai", pe.message, { userId: args.userId, requestId: res.requestId, detail: { feature: args.feature, model: ref.model, category: pe.category } });
      if (pe.category === "refusal") throw new AiUnavailableError("refusal", "The AI couldn't analyze this. Try a different photo or describe the food.");
      if (pe.category === "not_configured") throw new AiUnavailableError("not_configured", "AI isn't configured correctly. Ask the administrator to check the API key.");
      if (pe.category === "rate_limited") throw new AiUnavailableError("rate_limited", "The AI service is busy. Please try again in a moment.");
      throw new AiUnavailableError("provider", "The AI service is unavailable right now. Please try again, or log manually.");
    }
  }
  throw lastError ?? new AiUnavailableError("invalid_output", "The AI returned an unexpected result.");
}

/**
 * Free-form text generation (coach, summaries). `minOutputTokens` raises the
 * stored output limit for replies that may legitimately be long (meal plans).
 * A reply that still hits the limit is trimmed to a complete sentence.
 */
export async function runText(args: RunArgs & { minOutputTokens?: number }): Promise<{ text: string; requestId: string; truncated: boolean }> {
  const settings = await loadSettings();
  const stored = settings.models[args.feature];
  const ref = { ...stored, maxOutputTokens: Math.max(stored.maxOutputTokens, args.minOutputTokens ?? 0) };
  const promptChars = args.system.length + args.turns.reduce((s, t) => s + t.content.length, 0);
  const res = await reserve(args.feature, args.userId, settings, { promptChars, images: 0 });
  try {
    const out = serverEnv.mockAi ? mockGenerate(args.feature, args.turns) : await generate({ ref, system: args.system, turns: args.turns });
    await finalize(res, "success", out.usage);
    const truncated = Boolean(out.truncated);
    return { text: truncated ? trimTruncatedReply(out.text) : out.text.trim(), requestId: res.requestId, truncated };
  } catch (e) {
    const pe = e instanceof AiProviderError ? e : new AiProviderError("unknown", "Unexpected AI error");
    await finalize(res, "error", (e as { usage?: ProviderUsage }).usage ?? null, { errorCategory: pe.category });
    await logAppError("ai", pe.message, { userId: args.userId, requestId: res.requestId, detail: { feature: args.feature, model: ref.model } });
    throw new AiUnavailableError("provider", "The AI service is unavailable right now. Please try again shortly.");
  }
}

export async function runTranscription(userId: string, audio: Buffer, mimeType: string, durationSeconds: number): Promise<string> {
  const settings = await loadSettings();
  const ref = settings.models.transcription;
  const res = await reserve("transcription", userId, settings, { promptChars: 0, images: 0, audioSeconds: durationSeconds });
  try {
    const out = serverEnv.mockAi
      ? { text: "Two scrambled eggs, two slices of toast with butter, and a coffee with milk.", usage: { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, audioSeconds: durationSeconds } }
      : await transcribe(ref, audio, mimeType, durationSeconds);
    // Price audio by duration; ignore token counts to avoid double counting.
    await finalize(res, "success", { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, audioSeconds: out.usage.audioSeconds ?? durationSeconds });
    return out.text.trim();
  } catch (e) {
    const pe = e instanceof AiProviderError ? e : new AiProviderError("unknown", "Unexpected AI error");
    await finalize(res, "error", null, { errorCategory: pe.category });
    await logAppError("ai", pe.message, { userId, requestId: res.requestId, detail: { feature: "transcription" } });
    throw new AiUnavailableError("provider", "Transcription failed. You can type instead, or use your keyboard's dictation.");
  }
}
