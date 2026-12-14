import { createHash, timingSafeEqual } from "node:crypto";

/** Drop an optional "Bearer " prefix and surrounding whitespace. */
function bare(v: string): string {
  return v.trim().replace(/^bearer\s+/i, "").trim();
}

/**
 * RevenueCat sends the Authorization header value configured in its dashboard.
 * Accept it with or without "Bearer " (on either side) and compare in constant
 * time (both values are hashed first so lengths never leak).
 */
export function checkWebhookAuth(header: string | null | undefined, secret: string | null | undefined): boolean {
  if (!secret || !header) return false;
  const want = bare(secret);
  const got = bare(header);
  if (!want || !got) return false;
  const a = createHash("sha256").update(got).digest();
  const b = createHash("sha256").update(want).digest();
  return timingSafeEqual(a, b);
}
