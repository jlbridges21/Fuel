import "server-only";
import { isAuthRetryableFetchError, type SupabaseClient, type User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { z } from "zod";
import { serverEnv } from "./env";
import { createAdminClient, createClient, requestToken } from "./supabase/server";

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface Profile {
  id: string;
  email: string;
  display_name: string | null;
  role: "user" | "staff" | "super_admin";
  status: "active" | "disabled";
  units: "imperial" | "metric";
  theme: "system" | "light" | "dark";
  timezone: string;
  onboarding_completed: boolean;
  preferences: Record<string, unknown>;
}

export interface AuthContext {
  user: User;
  profile: Profile;
  supabase: SupabaseClient;
}

/** Authenticate the request and load the profile. Rejects disabled accounts. */
export async function requireUser(): Promise<AuthContext> {
  const supabase = await createClient();
  const token = await requestToken();
  // Checked with the auth server either way: signature, expiry, and that the user still exists.
  const {
    data: { user },
    error: authError,
  } = await (token ? supabase.auth.getUser(token) : supabase.auth.getUser());
  // The auth server being unreachable is not a sign-out.
  if (!user && authError && isAuthRetryableFetchError(authError)) throw new HttpError(503, "auth_unavailable", "Couldn't check your sign-in. Please try again.");
  if (!user) throw new HttpError(401, "unauthenticated", "Please sign in again.");

  let { data: profile } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle<Profile>();
  if (!profile) {
    // Profile should be created by the auth trigger; recover gracefully.
    const admin = createAdminClient();
    await admin
      .from("profiles")
      .upsert({ id: user.id, email: (user.email ?? "").toLowerCase() }, { onConflict: "id", ignoreDuplicates: true });
    ({ data: profile } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle<Profile>());
    if (!profile) throw new HttpError(403, "no_profile", "Your account isn't set up yet.");
  }
  if (profile.status === "disabled") throw new HttpError(403, "disabled", "This account has been disabled.");

  // Bootstrap: the configured SUPER_ADMIN_EMAIL is promoted server-side.
  const superEmail = serverEnv.superAdminEmail;
  if (superEmail && profile.email === superEmail && profile.role !== "super_admin" && user.email_confirmed_at) {
    await createAdminClient().from("profiles").update({ role: "super_admin" }).eq("id", user.id);
    profile.role = "super_admin";
  }
  return { user, profile, supabase };
}

export async function requireAdmin(): Promise<AuthContext> {
  const ctx = await requireUser();
  if (ctx.profile.role !== "super_admin") throw new HttpError(403, "forbidden", "Administrator access required.");
  return ctx;
}

export async function parseJson<T extends z.ZodType>(req: Request, schema: T, maxBytes = 200_000): Promise<z.infer<T>> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxBytes) throw new HttpError(413, "too_large", "Request is too large.");
  let body: unknown;
  try {
    const text = await req.text();
    if (text.length > maxBytes) throw new HttpError(413, "too_large", "Request is too large.");
    body = text ? JSON.parse(text) : {};
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, "bad_json", "Invalid request body.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new HttpError(400, "invalid", parsed.error.issues[0]?.message ?? "Invalid request.");
  }
  return parsed.data;
}

export function parseQuery<T extends z.ZodType>(url: string, schema: T): z.infer<T> {
  const params = Object.fromEntries(new URL(url).searchParams.entries());
  const parsed = schema.safeParse(params);
  if (!parsed.success) throw new HttpError(400, "invalid", parsed.error.issues[0]?.message ?? "Invalid query.");
  return parsed.data;
}

export const uuid = z.string().uuid();
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date");

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json(data, { ...init, headers: { "Cache-Control": "no-store", ...(init?.headers ?? {}) } });
}

/** Wrap a handler: converts thrown errors into safe JSON responses. */
export function handler<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) {
        return NextResponse.json({ error: e.message, code: e.code }, { status: e.status, headers: { "Cache-Control": "no-store" } });
      }
      const pgCode = (e as { code?: string })?.code;
      if (pgCode === "40001") return NextResponse.json({ error: "This item changed elsewhere. Refresh and try again.", code: "conflict" }, { status: 409 });
      if (pgCode === "P0002") return NextResponse.json({ error: "Item not found.", code: "not_found" }, { status: 404 });
      if (pgCode === "42501") return NextResponse.json({ error: "Not allowed.", code: "forbidden" }, { status: 403 });
      console.error("[api] unhandled error", e instanceof Error ? e.message : e);
      return NextResponse.json({ error: "Something went wrong. Please try again.", code: "server_error" }, { status: 500 });
    }
  };
}

/** Throw if a Supabase query returned an error. */
export function check<T>(res: { data: T; error: { message: string; code?: string } | null }): T {
  if (res.error) {
    const err = new Error(res.error.message) as Error & { code?: string };
    err.code = res.error.code;
    throw err;
  }
  return res.data;
}

/** Record a sanitized application error (never includes payloads or secrets). */
export async function logAppError(
  category: "ai" | "nutrition_db" | "upload" | "notification" | "cleanup" | "app",
  message: string,
  opts: { userId?: string | null; requestId?: string | null; detail?: Record<string, unknown> } = {},
) {
  try {
    await createAdminClient()
      .from("app_error_logs")
      .insert({
        category,
        message: message.slice(0, 300),
        user_id: opts.userId ?? null,
        request_id: opts.requestId ?? null,
        detail: opts.detail ?? null,
      });
  } catch {
    // never throw from error logging
  }
}
