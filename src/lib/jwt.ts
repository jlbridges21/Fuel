import "server-only";
import { createPrivateKey, createPublicKey, sign, verify, type JsonWebKey } from "crypto";

/** The two small pieces of JWT Apple's services need: ES256 signing and RS256 verification. */

export function signEs256(privateKeyPem: string, header: Record<string, unknown>, payload: Record<string, unknown>): string {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const data = `${enc({ alg: "ES256", typ: "JWT", ...header })}.${enc(payload)}`;
  const sig = sign("sha256", Buffer.from(data), { key: createPrivateKey(privateKeyPem), dsaEncoding: "ieee-p1363" });
  return `${data}.${sig.toString("base64url")}`;
}

export interface Jwk extends JsonWebKey {
  kid?: string;
}

/** Verifies the signature only and returns the claims; callers check issuer, audience and expiry. */
export function verifyRs256(token: string, keys: Jwk[]): Record<string, unknown> | null {
  try {
    const [h, p, s] = token.split(".");
    if (!h || !p || !s) return null;
    const header = JSON.parse(Buffer.from(h, "base64url").toString()) as { alg?: string; kid?: string };
    const jwk = keys.find((k) => k.kid === header.kid);
    if (header.alg !== "RS256" || !jwk) return null;
    const ok = verify("RSA-SHA256", Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(s, "base64url"));
    return ok ? (JSON.parse(Buffer.from(p, "base64url").toString()) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
