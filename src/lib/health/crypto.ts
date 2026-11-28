import "server-only";
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from "crypto";
import { serverEnv } from "../env";

/**
 * AES-256-GCM encryption for stored integration credentials (e.g. Garmin key).
 * Key: FUEL_ENCRYPTION_KEY (64 hex chars) if set; otherwise derived via HKDF
 * from the Supabase secret key (so no extra setup is required). If you rotate
 * the Supabase secret without setting FUEL_ENCRYPTION_KEY, users reconnect Garmin.
 */
function key(): Buffer {
  const explicit = process.env.FUEL_ENCRYPTION_KEY?.trim();
  if (explicit && /^[0-9a-f]{64}$/i.test(explicit)) return Buffer.from(explicit, "hex");
  return Buffer.from(hkdfSync("sha256", serverEnv.supabaseSecretKey, "fuel-health-credentials", "aes-256-gcm", 32));
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function decrypt(payload: string): string {
  const [v, iv, tag, data] = payload.split(".");
  if (v !== "v1") throw new Error("Unsupported credential format");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function safeEqualHex(a: string, b: string) {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Restricted, write-only health sync token. Shown once; stored only as a hash. */
export function newSyncToken(): string {
  return `fhs_${randomBytes(32).toString("base64url")}`;
}

/**
 * Pull the sync token out of an Authorization header. Tolerant of what
 * Shortcuts users end up typing: missing space after "Bearer", any case,
 * stray quotes, or a trailing newline from the saved key file.
 */
export function extractSyncToken(header: string | null | undefined): string | null {
  const m = (header ?? "").match(/fhs_[A-Za-z0-9_-]{30,}/);
  return m ? m[0] : null;
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
export function newPairingCode(): string {
  const bytes = randomBytes(8);
  const chars = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4)}`;
}

export function normalizePairingCode(input: string): string {
  const c = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}
