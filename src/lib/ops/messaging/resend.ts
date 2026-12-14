import "server-only";
import { opsEnv } from "../../env";

/**
 * Minimal Resend client over fetch (so tests can point RESEND_API_BASE_URL at a
 * mock). Retries 429/5xx with exponential backoff and honours Retry-After.
 */
export interface ResendEmail {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string | null;
  headers?: Record<string, string>;
  tags?: Array<{ name: string; value: string }>;
  idempotencyKey: string;
}

export class ResendError extends Error {
  constructor(
    public status: number | null,
    message: string,
  ) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Resend tag values: ASCII letters, numbers, underscores and dashes, ≤ 256 chars. */
export function tagValue(v: string): string {
  return v.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 256) || "none";
}

/** "Point & Eat <hi@pointandeat.com>" → "hi@pointandeat.com" */
export function addressOf(from: string | null | undefined): string | null {
  if (!from) return null;
  const m = from.match(/<([^>]+)>/);
  const a = (m ? m[1] : from).trim();
  return /^[^\s@]+@[^\s@]+$/.test(a) ? a : null;
}

export async function sendViaResend(email: ResendEmail, opts: { maxAttempts?: number; baseDelayMs?: number } = {}): Promise<{ id: string }> {
  const key = opsEnv.resendApiKey;
  if (!key) throw new ResendError(null, "RESEND_API_KEY is not set.");
  const maxAttempts = opts.maxAttempts ?? 4;
  const baseDelay = opts.baseDelayMs ?? 400;
  const body = JSON.stringify({
    from: email.from,
    to: [email.to],
    subject: email.subject,
    html: email.html,
    text: email.text,
    ...(email.replyTo ? { reply_to: email.replyTo } : {}),
    ...(email.headers && Object.keys(email.headers).length ? { headers: email.headers } : {}),
    ...(email.tags?.length ? { tags: email.tags.map((t) => ({ name: tagValue(t.name), value: tagValue(t.value) })) } : {}),
  });
  let lastErr: ResendError | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${opsEnv.resendApiBase.replace(/\/$/, "")}/emails`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": email.idempotencyKey.slice(0, 256) },
        body,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      lastErr = new ResendError(null, `Couldn't reach Resend: ${(e as Error).message?.slice(0, 120) ?? "network error"}`);
      if (attempt < maxAttempts) await sleep(baseDelay * 2 ** (attempt - 1));
      continue;
    }
    const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (res.ok && data.id) return { id: data.id };
    const message = `Resend ${res.status}: ${(data.message ?? data.name ?? "error").slice(0, 200)}`;
    lastErr = new ResendError(res.status, message);
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt === maxAttempts) break;
    const retryAfter = Number(res.headers.get("retry-after"));
    await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 5000) : baseDelay * 2 ** (attempt - 1));
  }
  throw lastErr ?? new ResendError(null, "Resend send failed.");
}
