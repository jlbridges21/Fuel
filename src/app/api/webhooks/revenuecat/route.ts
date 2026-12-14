import { NextResponse } from "next/server";
import { logAppError } from "@/lib/api";
import { opsEnv } from "@/lib/env";
import { checkWebhookAuth } from "@/lib/ops/billing/auth";
import { ingestRevenueCatWebhook } from "@/lib/ops/billing/apply";
import type { RcWebhookBody } from "@/lib/ops/billing/types";
import { markRun } from "@/lib/ops/state";

const MAX_BYTES = 512_000;

const json = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * RevenueCat webhook. Every payload is stored (idempotent on event id) and
 * then applied. After storing we always answer 200 — RevenueCat retries
 * non-2xx responses, and a processing bug shouldn't cause a retry storm;
 * errors are kept on the stored event and in app_error_logs instead.
 */
export async function POST(req: Request) {
  const secret = opsEnv.revenuecatWebhookAuth;
  if (!secret) return json({ error: "RevenueCat webhook is not configured. Set REVENUECAT_WEBHOOK_AUTH." }, 503);
  if (!checkWebhookAuth(req.headers.get("authorization"), secret)) return json({ error: "Unauthorized" }, 401);

  let body: RcWebhookBody;
  try {
    const text = await req.text();
    if (text.length > MAX_BYTES) return json({ error: "Payload too large" }, 413);
    body = JSON.parse(text) as RcWebhookBody;
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  const e = body?.event;
  if (!e || typeof e !== "object" || typeof e.id !== "string" || !e.id || e.id.length > 200 || typeof e.type !== "string") {
    return json({ error: "Missing event.id or event.type" }, 400);
  }

  try {
    const r = await ingestRevenueCatWebhook(body);
    await markRun("revenuecat_webhook", { type: e.type, status: r.status, matched: r.matched }, r.error ?? null);
    return json({ ok: true, status: r.status, matched: r.matched });
  } catch (err) {
    // Storing failed (database down?): let RevenueCat retry.
    const msg = err instanceof Error ? err.message : String(err);
    await logAppError("app", "RevenueCat webhook could not store event", { detail: { event_id: e.id, type: e.type, error: msg.slice(0, 300) } });
    await markRun("revenuecat_webhook", { type: e.type, status: "store_failed" }, msg).catch(() => undefined);
    return json({ error: "Could not store event" }, 500);
  }
}
