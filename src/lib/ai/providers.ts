import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI, { toFile } from "openai";
import { serverEnv } from "../env";
import { SUPPORTED_MODELS, type ModelRef } from "./settings";

export interface ImageInput {
  base64: string;
  mediaType: "image/jpeg" | "image/png" | "image/webp";
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ProviderUsage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  audioSeconds?: number;
}

export interface ProviderResult {
  text: string;
  usage: ProviderUsage;
  /** Free text only: the reply stopped at the output limit. */
  truncated?: boolean;
}

export class AiProviderError extends Error {
  constructor(
    public category: "not_configured" | "rate_limited" | "unavailable" | "invalid_request" | "refusal" | "timeout" | "unknown",
    message: string,
    /** Provider may have billed for this request (e.g. timeout after generation). */
    public mayHaveBilled = false,
  ) {
    super(message);
  }
}

let anthropicClient: Anthropic | null = null;
let openaiClient: OpenAI | null = null;

function anthropic(): Anthropic {
  const key = serverEnv.anthropicKey;
  if (!key) throw new AiProviderError("not_configured", "Anthropic API key is not configured");
  anthropicClient ??= new Anthropic({ apiKey: key, maxRetries: 1, timeout: AI_DEADLINE_MS });
  return anthropicClient;
}

function openai(): OpenAI {
  const key = serverEnv.openaiKey;
  if (!key) throw new AiProviderError("not_configured", "OpenAI API key is not configured");
  openaiClient ??= new OpenAI({ apiKey: key, maxRetries: 1, timeout: AI_DEADLINE_MS });
  return openaiClient;
}

function mapAnthropicError(e: unknown): AiProviderError {
  if (e instanceof AiProviderError) return e;
  if (e instanceof Anthropic.APIUserAbortError) return new AiProviderError("timeout", "AI provider timed out", true);
  if (e instanceof Anthropic.RateLimitError) return new AiProviderError("rate_limited", "AI provider rate limit");
  if (e instanceof Anthropic.BadRequestError) return new AiProviderError("invalid_request", "AI request was rejected");
  if (e instanceof Anthropic.AuthenticationError) return new AiProviderError("not_configured", "AI provider authentication failed");
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new AiProviderError("timeout", "AI provider timed out", true);
  if (e instanceof Anthropic.APIConnectionError) return new AiProviderError("unavailable", "Could not reach AI provider");
  if (e instanceof Anthropic.InternalServerError) return new AiProviderError("unavailable", "AI provider unavailable");
  if (e instanceof Anthropic.APIError) return new AiProviderError("unknown", `AI provider error ${e.status ?? ""}`.trim());
  return new AiProviderError("unknown", "Unexpected AI error");
}

function mapOpenAiError(e: unknown): AiProviderError {
  if (e instanceof AiProviderError) return e;
  if (e instanceof OpenAI.APIUserAbortError) return new AiProviderError("timeout", "AI provider timed out", true);
  if (e instanceof OpenAI.RateLimitError) return new AiProviderError("rate_limited", "AI provider rate limit");
  if (e instanceof OpenAI.BadRequestError) return new AiProviderError("invalid_request", "AI request was rejected");
  if (e instanceof OpenAI.AuthenticationError) return new AiProviderError("not_configured", "AI provider authentication failed");
  if (e instanceof OpenAI.APIConnectionTimeoutError) return new AiProviderError("timeout", "AI provider timed out", true);
  if (e instanceof OpenAI.APIConnectionError) return new AiProviderError("unavailable", "Could not reach AI provider");
  if (e instanceof OpenAI.InternalServerError) return new AiProviderError("unavailable", "AI provider unavailable");
  if (e instanceof OpenAI.APIError) return new AiProviderError("unknown", `AI provider error ${e.status ?? ""}`.trim());
  return new AiProviderError("unknown", "Unexpected AI error");
}

/** Our host stops a request after 60 seconds, so the AI gets less than that in all, retries included. */
export const AI_DEADLINE_MS = 45_000;

interface GenerateArgs {
  /** When to give up. */
  deadline?: number;
  ref: ModelRef;
  system: string;
  /** Conversation; images (if any) are attached to the LAST user turn. */
  turns: ChatTurn[];
  images?: ImageInput[];
  /** When provided, the provider must return JSON matching this schema. */
  jsonSchema?: Record<string, unknown>;
  schemaName?: string;
  /** Use high image detail (labels) vs. low/auto (food photos). */
  highDetail?: boolean;
}

export async function generate(args: GenerateArgs): Promise<ProviderResult> {
  return args.ref.provider === "anthropic" ? generateAnthropic(args) : generateOpenAI(args);
}

const within = (deadline = Date.now() + AI_DEADLINE_MS) => ({ signal: AbortSignal.timeout(Math.max(1000, deadline - Date.now())) });

async function generateAnthropic({ ref, system, turns, images, jsonSchema, deadline }: GenerateArgs): Promise<ProviderResult> {
  const client = anthropic();
  const info = SUPPORTED_MODELS.find((m) => m.model === ref.model);
  const messages: Anthropic.MessageParam[] = turns.map((t, idx) => {
    if (idx === turns.length - 1 && t.role === "user" && images?.length) {
      return {
        role: "user",
        content: [
          ...images.map(
            (img): Anthropic.ImageBlockParam => ({
              type: "image",
              source: { type: "base64", media_type: img.mediaType, data: img.base64 },
            }),
          ),
          { type: "text", text: t.content },
        ],
      };
    }
    return { role: t.role, content: t.content };
  });

  // Cost control: run without extended reasoning where the model allows it.
  let thinking: Anthropic.ThinkingConfigParam | undefined;
  if (info?.canDisableThinking) thinking = { type: "disabled" };
  else if (ref.model.startsWith("claude-sonnet-5-5")) thinking = { type: "between_tools" };

  try {
    const res = await client.messages.create({
      model: ref.model,
      max_tokens: ref.maxOutputTokens,
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      messages,
      ...(thinking ? { thinking } : {}),
      output_config: {
        effort: "low",
        ...(jsonSchema ? { format: { type: "json_schema" as const, schema: jsonSchema } } : {}),
      },
    }, within(deadline));

    const usage: ProviderUsage = {
      inputTokens: (res.usage.input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0),
      outputTokens: res.usage.output_tokens ?? 0,
      cachedInputTokens: res.usage.cache_read_input_tokens ?? 0,
    };

    if (res.stop_reason === "refusal") {
      throw Object.assign(new AiProviderError("refusal", "The AI declined this request"), { usage });
    }
    const text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    if (res.stop_reason === "max_tokens" && jsonSchema) {
      throw Object.assign(new AiProviderError("invalid_request", "AI response was truncated"), { usage, mayHaveBilled: true });
    }
    return { text, usage, truncated: res.stop_reason === "max_tokens" };
  } catch (e) {
    if (e instanceof AiProviderError) throw e;
    throw mapAnthropicError(e);
  }
}

async function generateOpenAI({ ref, system, turns, images, jsonSchema, schemaName, highDetail, deadline }: GenerateArgs): Promise<ProviderResult> {
  const client = openai();
  const input: OpenAI.Responses.ResponseInput = turns.map((t, idx) => {
    if (idx === turns.length - 1 && t.role === "user" && images?.length) {
      return {
        role: "user" as const,
        content: [
          ...images.map((img) => ({
            type: "input_image" as const,
            image_url: `data:${img.mediaType};base64,${img.base64}`,
            detail: highDetail ? ("high" as const) : ("low" as const),
          })),
          { type: "input_text" as const, text: t.content },
        ],
      };
    }
    return { role: t.role, content: t.content };
  });

  try {
    const res = await client.responses.create({
      model: ref.model,
      instructions: system,
      input,
      max_output_tokens: ref.maxOutputTokens,
      reasoning: { effort: "low" },
      ...(jsonSchema
        ? { text: { format: { type: "json_schema" as const, name: schemaName ?? "result", schema: jsonSchema, strict: true } } }
        : {}),
    }, within(deadline));
    const cached = res.usage?.input_tokens_details?.cached_tokens ?? 0;
    const usage: ProviderUsage = {
      inputTokens: Math.max(0, (res.usage?.input_tokens ?? 0) - cached),
      outputTokens: res.usage?.output_tokens ?? 0,
      cachedInputTokens: cached,
    };
    if (res.status === "incomplete" && (jsonSchema || !res.output_text)) {
      throw Object.assign(new AiProviderError("invalid_request", "AI response was truncated"), { usage, mayHaveBilled: true });
    }
    return { text: res.output_text ?? "", usage, truncated: res.status === "incomplete" };
  } catch (e) {
    if (e instanceof AiProviderError) throw e;
    throw mapOpenAiError(e);
  }
}

/** Speech-to-text (OpenAI). Audio is never stored. */
export async function transcribe(ref: ModelRef, audio: Buffer, mimeType: string, durationSeconds: number): Promise<ProviderResult> {
  if (ref.provider !== "openai") throw new AiProviderError("not_configured", "Transcription requires an OpenAI model");
  const client = openai();
  const ext = mimeType.includes("mp4") || mimeType.includes("m4a") || mimeType.includes("aac") ? "m4a" : mimeType.includes("ogg") ? "ogg" : mimeType.includes("wav") ? "wav" : "webm";
  try {
    const file = await toFile(audio, `recording.${ext}`, { type: mimeType });
    const res = await client.audio.transcriptions.create({
      model: ref.model,
      file,
      response_format: "json",
      prompt: "A person describing food and drinks they ate, with quantities.",
    }, within());
    let usage: ProviderUsage = { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, audioSeconds: durationSeconds };
    if (res.usage?.type === "tokens") {
      usage = {
        inputTokens: res.usage.input_tokens,
        outputTokens: res.usage.output_tokens,
        cachedInputTokens: 0,
        audioSeconds: durationSeconds,
      };
    } else if (res.usage?.type === "duration") {
      usage = { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, audioSeconds: res.usage.seconds };
    }
    return { text: res.text, usage };
  } catch (e) {
    throw mapOpenAiError(e);
  }
}
