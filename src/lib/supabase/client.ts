"use client";
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NATIVE } from "../native/flag";
import { nativeSupabase } from "../native/session";

let client: SupabaseClient | null = null;

export function supabaseBrowser(): SupabaseClient {
  if (NATIVE) return nativeSupabase();
  client ??= createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!,
  );
  return client;
}
