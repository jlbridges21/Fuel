import { createHmac, timingSafeEqual } from "crypto";

/**
 * Svix webhook signature check (Resend webhooks). Pure (unit-tested).
 * Secret "whsec_<base64>"; signature header "v1,<base64> v1,<base64>";
 * HMAC-SHA256 over `${id}.${timestamp}.${rawBody}`; timestamps more than
 * 5 minutes off are rejected (replay protection).
 */
export const SVIX_TOLERANCE_SECONDS = 5 * 60;

export interface SvixHeaders {
  id: string | null;
  timestamp: string | null;
  signature: string | null;
}

export type SvixResult = { ok: true } | { ok: false; reason: "missing_headers" | "bad_timestamp" | "stale" | "bad_signature" | "bad_secret" };

export function svixSign(secret: string, id: string, timestamp: string | number, body: string): string {
  const key = Buffer.from(secret.startsWith("whsec_") ? secret.slice(6) : secret, "base64");
  return createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
}

export function verifySvix(h: SvixHeaders, rawBody: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): SvixResult {
  if (!h.id || !h.timestamp || !h.signature) return { ok: false, reason: "missing_headers" };
  if (!/^\d{1,12}$/.test(h.timestamp)) return { ok: false, reason: "bad_timestamp" };
  const ts = Number(h.timestamp);
  if (Math.abs(nowSeconds - ts) > SVIX_TOLERANCE_SECONDS) return { ok: false, reason: "stale" };
  let expected: Buffer;
  try {
    expected = Buffer.from(svixSign(secret, h.id, h.timestamp, rawBody), "base64");
    if (!expected.length) return { ok: false, reason: "bad_secret" };
  } catch {
    return { ok: false, reason: "bad_secret" };
  }
  for (const part of h.signature.split(" ")) {
    const [version, sig] = part.split(",", 2);
    if (version !== "v1" || !sig) continue;
    const given = Buffer.from(sig, "base64");
    if (given.length === expected.length && timingSafeEqual(given, expected)) return { ok: true };
  }
  return { ok: false, reason: "bad_signature" };
}
