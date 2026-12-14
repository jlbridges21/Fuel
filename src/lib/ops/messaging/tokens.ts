import "server-only";
import { createHmac, timingSafeEqual } from "crypto";
import { opsEnv, serverEnv } from "../../env";

/**
 * HMAC-signed links for email: one-click unsubscribe ("u") and the
 * cancellation survey ("c"). Format: base64url(json).base64url(hmac-sha256).
 * Unsubscribe tokens don't expire (CAN-SPAM: links must keep working).
 */
export type TokenKind = "u" | "c";
export interface TokenPayload {
  k: TokenKind;
  /** user id */
  u: string;
  /** message_log id (optional) */
  m?: string;
  /** issued at (unix seconds) */
  i?: number;
}

const b64url = (b: Buffer) => b.toString("base64url");

export function signToken(payload: TokenPayload, secret: string): string {
  const body = b64url(Buffer.from(JSON.stringify(payload)));
  const sig = b64url(createHmac("sha256", secret).update(body).digest());
  return `${body}.${sig}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Timing-safe verify. Returns the payload or null for anything tampered/malformed. */
export function verifyToken(token: string | null | undefined, secret: string, kind?: TokenKind): TokenPayload | null {
  if (!token || token.length > 1000) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const expected = createHmac("sha256", secret).update(parts[0]).digest();
  let given: Buffer;
  try {
    given = Buffer.from(parts[1], "base64url");
  } catch {
    return null;
  }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as TokenPayload;
    if ((p.k !== "u" && p.k !== "c") || typeof p.u !== "string" || !UUID.test(p.u)) return null;
    if (p.m !== undefined && (typeof p.m !== "string" || !UUID.test(p.m))) return null;
    if (kind && p.k !== kind) return null;
    return p;
  } catch {
    return null;
  }
}

/** EMAIL_UNSUBSCRIBE_SECRET, else a key derived from CRON_SECRET or the Supabase secret key. */
export function tokenSecret(): string {
  const explicit = opsEnv.unsubscribeSecret;
  if (explicit) return explicit;
  let base = serverEnv.cronSecret;
  if (!base) {
    try {
      base = serverEnv.supabaseSecretKey;
    } catch {
      base = undefined;
    }
  }
  if (!base) throw new Error("No secret available to sign email links. Set EMAIL_UNSUBSCRIBE_SECRET.");
  return createHmac("sha256", base).update("point-and-eat:email-links:v1").digest("hex");
}

export function unsubscribeToken(userId: string, messageId?: string | null): string {
  return signToken({ k: "u", u: userId, ...(messageId ? { m: messageId } : {}) }, tokenSecret());
}

export function cancelSurveyToken(userId: string, now = new Date()): string {
  return signToken({ k: "c", u: userId, i: Math.floor(now.getTime() / 1000) }, tokenSecret());
}

export function readToken(token: string | null | undefined, kind: TokenKind): TokenPayload | null {
  try {
    return verifyToken(token, tokenSecret(), kind);
  } catch {
    return null;
  }
}

export function unsubscribePageUrl(token: string): string {
  return `${serverEnv.appUrl.replace(/\/$/, "")}/unsubscribe?t=${encodeURIComponent(token)}`;
}

export function unsubscribePostUrl(token: string): string {
  return `${serverEnv.appUrl.replace(/\/$/, "")}/api/unsubscribe?t=${encodeURIComponent(token)}`;
}

export function cancelSurveyUrl(userId: string): string {
  return `${serverEnv.appUrl.replace(/\/$/, "")}/cancel-survey?t=${encodeURIComponent(cancelSurveyToken(userId))}`;
}
