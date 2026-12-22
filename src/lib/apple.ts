import "server-only";
import type { User } from "@supabase/supabase-js";
import { APP_BUNDLE_ID, appleEnv } from "./env";
import { decrypt, encrypt, sha256 } from "./health/crypto";
import { signEs256, verifyRs256, type Jwk } from "./jwt";
import { createAdminClient } from "./supabase/server";

/** Apple's id for this person (the `sub` of their Apple identity), if they use Sign in with Apple. */
export function appleSubject(user: User): string | null {
  const identity = user.identities?.find((i) => i.provider === "apple");
  if (!identity) return null;
  const sub = identity.identity_data?.sub;
  return typeof sub === "string" ? sub : identity.id;
}

export function hasPassword(user: User): boolean {
  if (user.identities?.length) return user.identities.some((i) => i.provider === "email");
  const providers = (user.app_metadata?.providers as string[] | undefined) ?? [user.app_metadata?.provider as string];
  return providers.includes("email");
}

let keys: { at: number; list: Jwk[] } | null = null;
async function appleKeys(force = false): Promise<Jwk[]> {
  if (!force && keys && Date.now() - keys.at < 6 * 3_600_000) return keys.list;
  const r = await fetch(`${appleEnv.base}/auth/keys`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`Apple keys: HTTP ${r.status}`);
  const list = ((await r.json()) as { keys: Jwk[] }).keys;
  keys = { at: Date.now(), list };
  return list;
}

/**
 * Proof that this person just completed the Apple sheet on their iPhone: a
 * fresh identity token for our app, for their own Apple ID, carrying the nonce
 * the app generated for this request.
 */
export async function verifyFreshAppleIdentity(identityToken: string, rawNonce: string, expectedSub: string): Promise<boolean> {
  const claims = verifyRs256(identityToken, await appleKeys()) ?? verifyRs256(identityToken, await appleKeys(true));
  if (!claims) return false;
  const now = Date.now() / 1000;
  return (
    claims.iss === "https://appleid.apple.com" &&
    claims.aud === APP_BUNDLE_ID &&
    claims.sub === expectedSub &&
    claims.nonce === sha256(rawNonce) &&
    typeof claims.exp === "number" &&
    claims.exp > now &&
    typeof claims.iat === "number" &&
    claims.iat > now - 600
  );
}

function clientSecret(): string {
  const now = Math.floor(Date.now() / 1000);
  return signEs256(appleEnv.signInPrivateKey!, { kid: appleEnv.signInKeyId }, { iss: appleEnv.teamId, iat: now, exp: now + 300, aud: "https://appleid.apple.com", sub: APP_BUNDLE_ID });
}

async function appleForm(path: string, fields: Record<string, string>) {
  return fetch(`${appleEnv.base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: APP_BUNDLE_ID, client_secret: clientSecret(), ...fields }),
    signal: AbortSignal.timeout(10_000),
  });
}

/** Trades the one-time code from the Apple sheet for a refresh token (the thing that can be revoked). */
export async function exchangeAppleCode(code: string): Promise<string | null> {
  if (!appleEnv.configured) return null;
  const r = await appleForm("/auth/token", { grant_type: "authorization_code", code });
  if (!r.ok) return null;
  const data = (await r.json()) as { refresh_token?: string };
  return data.refresh_token ?? null;
}

export async function saveAppleToken(userId: string, refreshToken: string) {
  const { error } = await createAdminClient().from("apple_accounts").upsert({ user_id: userId, refresh_token_enc: encrypt(refreshToken), updated_at: new Date().toISOString() });
  if (error) throw error;
}

/**
 * Ends Point & Eat's access to this person's Apple ID. Returns "none" when
 * there is no token to revoke, "failed" when Apple couldn't be asked.
 */
export async function revokeApple(userId: string, freshToken: string | null = null): Promise<"revoked" | "none" | "failed"> {
  const { data } = await createAdminClient().from("apple_accounts").select("refresh_token_enc").eq("user_id", userId).maybeSingle();
  let token = freshToken;
  if (!token && data?.refresh_token_enc) {
    try {
      token = decrypt(data.refresh_token_enc as string);
    } catch {
      return "failed"; // the encryption key changed
    }
  }
  if (!token) return appleEnv.configured ? "none" : "failed";
  if (!appleEnv.configured) return "failed";
  const r = await appleForm("/auth/revoke", { token, token_type_hint: "refresh_token" }).catch(() => null);
  return r?.ok ? "revoked" : "failed";
}
