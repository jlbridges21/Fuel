import "server-only";
import { NextResponse } from "next/server";
import { AiUnavailableError } from "./run";

/** Map AI availability errors to friendly responses; rethrow anything else. */
export function aiErrorResponse(e: unknown): Response {
  if (e instanceof AiUnavailableError) {
    const status = e.reason === "rate_limited" ? 429 : e.reason === "budget" || e.reason === "essential_only" || e.reason === "trial_ended" ? 402 : e.reason === "disabled" || e.reason === "not_configured" ? 503 : 502;
    return NextResponse.json({ error: e.message, code: `ai_${e.reason}` }, { status, headers: { "Cache-Control": "no-store" } });
  }
  throw e;
}
