"use client";
import { AI_CONSENT_NEEDED_EVENT } from "../consent-info";
import { NATIVE } from "../native/flag";
import { tellShell } from "../native/shell";
import { apiFetch } from "./http";
import { openPaywall } from "./paywall";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public data?: Record<string, unknown>,
  ) {
    super(message);
  }
}

/** Fetch JSON from our API with friendly error handling. */
export async function api<T = unknown>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new ApiError(0, "offline", "You're offline. Check your connection and try again.");
  }
  const { json, ...rest } = init ?? {};
  let res: Response;
  try {
    res = await apiFetch(path, {
      ...rest,
      headers: { ...(json !== undefined ? { "Content-Type": "application/json" } : {}), ...(rest.headers ?? {}) },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, "network", "Couldn't reach Point & Eat. Check your connection and try again.");
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (data.code === "ai_trial_ended") openPaywall("trial_ended");
    if (data.code === "ai_consent") window.dispatchEvent(new Event(AI_CONSENT_NEEDED_EVENT));
    // The iPhone app returns to sign-in by itself, and only when the session is really over.
    if (res.status === 401 && !NATIVE && typeof window !== "undefined") {
      // Hard navigation on purpose: clears in-memory state after the session expired.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
    }
    throw new ApiError(res.status, String(data.code ?? "error"), String(data.error ?? "Something went wrong."), data);
  }
  return data as T;
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error && e.message) return e.message;
  return "Something went wrong.";
}

export function newRequestId(): string {
  return crypto.randomUUID();
}

export function haptic(kind: "light" | "select" | "success" | "warning" | "error" = "light") {
  if (NATIVE) return tellShell("haptic", { kind });
  try {
    if ("vibrate" in navigator) navigator.vibrate(kind === "success" ? [10, 30, 10] : kind === "warning" ? 30 : 8);
  } catch {
    /* unsupported (iOS Safari) */
  }
}
