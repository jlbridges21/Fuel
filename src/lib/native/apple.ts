"use client";
import { api } from "../client/api";
import { native } from "./native";
import type { AppleCredential } from "./plugins";
import { nativeSession, nativeSupabase } from "./session";

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

/** A random value and its SHA-256. Apple signs the hash; the server checks the original, so a stolen token can't be replayed. */
async function newNonce(): Promise<{ raw: string; hashed: string }> {
  const raw = hex(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return { raw, hashed: hex(new Uint8Array(digest)) };
}

/** Fired once Apple's name is on the profile, which can be after the profile was first loaded. */
export const PROFILE_CHANGED = "pe-profile-changed";

export class AppleCanceled extends Error {}

/** Shows Apple's sheet. Throws AppleCanceled when the person closes it. */
export async function askApple(): Promise<{ credential: AppleCredential; nonce: string }> {
  const { raw, hashed } = await newNonce();
  try {
    return { credential: await (await native()).Apple.signIn({ nonce: hashed }), nonce: raw };
  } catch (e) {
    if ((e as { code?: string }).code === "canceled") throw new AppleCanceled();
    throw new Error("Sign in with Apple didn't work. Check that you're signed in to your Apple Account in Settings, then try again.");
  }
}

/** Saved until the server has them: Apple sends the name only the very first time, and the code works once. */
const PENDING = "apple-pending";
interface Pending {
  name?: string;
  authorizationCode?: string;
  at: number;
}

export async function signInWithApple(): Promise<void> {
  const { credential, nonce } = await askApple();
  const { data, error } = await nativeSupabase().auth.signInWithIdToken({ provider: "apple", token: credential.identityToken, nonce });
  if (error || !data.user) {
    if (error?.code === "user_banned") throw new Error("This account has been disabled.");
    throw new Error("Couldn't sign in with Apple. Please try again.");
  }
  const name = [credential.givenName, credential.familyName].filter(Boolean).join(" ").trim().slice(0, 60);
  const pending: Pending = { name: name || undefined, authorizationCode: credential.authorizationCode ?? undefined, at: Date.now() };
  const { Store } = await native();
  await Store.write({ user: data.user.id, name: PENDING, value: JSON.stringify(pending) }).catch(() => undefined);
  await sendPendingApple(pending);
}

/** Also called at launch, in case the connection dropped right after the first sign-in. */
export async function sendPendingApple(known?: Pending): Promise<void> {
  const s = nativeSession();
  if (s.state !== "in") return;
  const { Store } = await native();
  try {
    const raw = known ? null : (await Store.read({ user: s.userId, name: PENDING })).value;
    const p = known ?? (raw ? (JSON.parse(raw) as Pending) : null);
    if (!p) return;
    // Apple's code expires after five minutes; the name doesn't.
    const authorizationCode = Date.now() - p.at < 5 * 60_000 ? p.authorizationCode : undefined;
    if (p.name || authorizationCode) await api("/api/auth/apple", { method: "POST", json: { name: p.name, authorizationCode } });
    if (p.name) window.dispatchEvent(new Event(PROFILE_CHANGED));
    await Store.remove({ user: s.userId, name: PENDING });
  } catch {
    /* sent at the next launch */
  }
}
