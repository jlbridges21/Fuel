import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { bearerToken } from "../app-origin";
import { serverEnv } from "../env";

/** The access token the iPhone app sent, if any. */
export async function requestToken(): Promise<string | null> {
  return bearerToken((await headers()).get("authorization"));
}

/**
 * Per-request client acting as the signed-in user (RLS enforced). A token in
 * the Authorization header wins over cookies, and never falls back to them.
 */
export async function createClient(): Promise<SupabaseClient> {
  const token = await requestToken();
  if (token) {
    return createSupabaseClient(serverEnv.supabaseUrl, serverEnv.supabasePublishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
  }
  const cookieStore = await cookies();
  return createServerClient(serverEnv.supabaseUrl, serverEnv.supabasePublishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component — the proxy refreshes sessions instead.
        }
      },
    },
  });
}

let admin: SupabaseClient | null = null;

/**
 * Service-role client. Bypasses RLS — use ONLY on the server, ONLY after
 * authorization checks, and only for platform tables or admin actions.
 */
export function createAdminClient(): SupabaseClient {
  admin ??= createSupabaseClient(serverEnv.supabaseUrl, serverEnv.supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return admin;
}
