"use client";
/**
 * The iPhone app's sign-in session. Supabase manages it; the only copy on the
 * device is in the Keychain (key "session", shared with future widgets).
 *
 * Someone is signed out only when they choose to, or when the sign-in server
 * says the session is no longer valid. A bad connection never does it.
 */
import { createClient, isAuthApiError, type SupabaseClient } from "@supabase/supabase-js";
import { useSyncExternalStore } from "react";
import { nativeConfig } from "./flag";
import { native } from "./native";

const KEY = "session";

export type NativeSession = { state: "loading" } | { state: "error" } | { state: "out" } | { state: "in"; userId: string };

let snapshot: NativeSession = { state: "loading" };
const listeners = new Set<() => void>();
function update(next: NativeSession) {
  if (next.state === snapshot.state && (next.state !== "in" || (snapshot.state === "in" && snapshot.userId === next.userId))) return;
  snapshot = next;
  listeners.forEach((l) => l());
}

export const nativeSession = () => snapshot;
const LOADING: NativeSession = { state: "loading" };
export function useNativeSession(): NativeSession {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => snapshot,
    () => LOADING,
  );
}

const storage = {
  getItem: async (key: string) => (await (await native()).Secure.get({ key })).value,
  setItem: async (key: string, value: string) => (await native()).Secure.set({ key, value }),
  removeItem: async (key: string) => (await native()).Secure.remove({ key }),
};

/**
 * Supabase drops the session on any refresh answer it considers final. Server
 * trouble and rate limits aren't, so they are reported as "try again later".
 */
export const sessionSafeFetch: typeof fetch = async (input, init) => {
  const res = await fetch(input, init);
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url.includes("grant_type=refresh_token") && (res.status >= 500 || res.status === 429 || res.status === 408)) {
    return new Response(await res.text(), { status: 503, headers: { "content-type": "application/json" } });
  }
  return res;
};

let client: SupabaseClient | null = null;
export function nativeSupabase(): SupabaseClient {
  if (client) return client;
  const c = nativeConfig();
  client = createClient(c.supabaseUrl, c.supabaseKey, {
    auth: { storage, storageKey: KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    global: { fetch: sessionSafeFetch },
  });
  client.auth.onAuthStateChange((event, session) => {
    if (session) update({ state: "in", userId: session.user.id });
    else if (event === "SIGNED_OUT") update({ state: "out" });
  });
  return client;
}

/** Reads the Keychain directly, so opening the app never waits for the network. */
export async function loadNativeSession(): Promise<void> {
  try {
    const raw = await storage.getItem(KEY);
    const id = raw ? (JSON.parse(raw) as { user?: { id?: string } }).user?.id : null;
    update(id ? { state: "in", userId: id } : { state: "out" });
  } catch {
    // Not the same as signed out: the Keychain can be briefly unavailable.
    update({ state: "error" });
    return;
  }
  nativeSupabase();
}

export type TokenResult = { token: string | null; unavailable: boolean };

/** The current access token, refreshed first if it has expired. */
export async function accessToken(): Promise<TokenResult> {
  const { data, error } = await nativeSupabase().auth.getSession();
  if (data.session) return { token: data.session.access_token, unavailable: false };
  return { token: null, unavailable: Boolean(error) && snapshot.state === "in" };
}

let refreshing: Promise<TokenResult> | null = null;
/** After a 401: a new token, shared by every request that failed at the same time. */
export async function renewToken(rejected: string): Promise<TokenResult> {
  const now = await accessToken();
  if (now.token && now.token !== rejected) return now; // another request already renewed it
  refreshing ??= nativeSupabase()
    .auth.refreshSession()
    .then(async ({ data, error }) => {
      if (isAuthApiError(error) && error.status >= 400 && error.status < 500 && error.status !== 429) {
        // Our server and the sign-in server both refused: the session was ended elsewhere.
        // Supabase alone would keep it until the old token's hour is up.
        await storage.removeItem(KEY).catch(() => undefined);
        update({ state: "out" });
        return { token: null, unavailable: false };
      }
      return { token: data.session?.access_token ?? null, unavailable: Boolean(error) && snapshot.state === "in" };
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** Ends the session on this iPhone, even without a connection. */
export async function endNativeSession(): Promise<void> {
  await Promise.race([nativeSupabase().auth.signOut({ scope: "local" }).catch(() => undefined), new Promise((r) => setTimeout(r, 4000))]);
  await storage.removeItem(KEY);
  update({ state: "out" });
}
