export const CODE_LENGTH = 6;
export const RESEND_SECONDS = 60;
/** Matches "Email OTP Expiration" in Supabase (see docs/ios-launch.md, Owner steps). */
export const CODE_VALID_MS = 60 * 60_000;

/** Digits only, so "123 456", "123-456" or a whole pasted sentence with the code works. */
export function cleanCode(raw: string): string {
  const exact = raw.match(/(?<!\d)\d{3}[\s-]?\d{3}(?!\d)/);
  return (exact ? exact[0] : raw).replace(/\D/g, "").slice(0, CODE_LENGTH);
}

/**
 * Supabase gives one answer for "wrong" and "expired" codes; when we know the
 * email went out over an hour ago, we can say which it is.
 */
export function authCodeError(e: { code?: string; status?: number; message?: string }, sentAt: number | null, now = Date.now()): string {
  if (e.status === 429 || e.code === "over_request_rate_limit") return "Too many tries. Wait a minute, then try again.";
  if (e.code === "otp_expired" || e.status === 403 || /expired|invalid/i.test(e.message ?? "")) {
    if (sentAt && now - sentAt > CODE_VALID_MS) return "That code has expired. Send a new one below.";
    return "That code isn't right. Check the newest email from us, or send a new code.";
  }
  if (e.code === "user_banned") return "This account has been disabled.";
  return "Couldn't check the code. Check your connection and try again.";
}
