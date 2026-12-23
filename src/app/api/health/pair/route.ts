import { z } from "zod";
import { handler, HttpError, ok, parseJson } from "@/lib/api";
import { newSyncToken, normalizePairingCode, sha256 } from "@/lib/health/crypto";
import { createAdminClient } from "@/lib/supabase/server";

const attempts = new Map<string, { n: number; at: number }>();

/**
 * Called by the Shortcut: exchanges a pairing code for a restricted,
 * write-only health sync token. No user session; identity comes from the code.
 */
export const POST = handler(async (req: Request) => {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const a = attempts.get(ip);
  const now = Date.now();
  if (a && now - a.at < 10 * 60_000 && a.n >= 10) throw new HttpError(429, "rate_limited", "Too many attempts. Wait 10 minutes and try again.");
  attempts.set(ip, a && now - a.at < 10 * 60_000 ? { n: a.n + 1, at: a.at } : { n: 1, at: now });

  const body = await parseJson(req, z.object({ code: z.string().min(4).max(20), device: z.string().max(60).optional() }), 2000);
  const admin = createAdminClient();
  const { data: row } = await admin.from("health_pairing_codes").select("*").eq("code_hash", sha256(normalizePairingCode(body.code))).maybeSingle();
  if (!row || row.redeemed_at || new Date(row.expires_at) < new Date() || row.attempts >= 5) {
    if (row) await admin.from("health_pairing_codes").update({ attempts: row.attempts + 1 }).eq("id", row.id);
    throw new HttpError(400, "invalid_code", "That code is invalid or expired. Get a new code in Point & Eat → Profile → Integrations.");
  }
  const { data: app } = await admin.from("health_integrations").select("id").eq("user_id", row.user_id).eq("provider", "apple_health").eq("method", "native").eq("status", "connected").maybeSingle();
  if (app) throw new HttpError(409, "native", "The Point & Eat iPhone app already syncs Apple Health for you, so this shortcut isn't needed.");
  // Single use: mark redeemed atomically.
  const { data: claimed } = await admin.from("health_pairing_codes").update({ redeemed_at: new Date().toISOString() }).eq("id", row.id).is("redeemed_at", null).select("id");
  if (!claimed?.length) throw new HttpError(400, "invalid_code", "That code was already used. Get a new code in Point & Eat.");

  const { data: integ } = await admin
    .from("health_integrations")
    .upsert({ user_id: row.user_id, provider: "apple_health", method: "shortcut", status: "pending", updated_at: new Date().toISOString() }, { onConflict: "user_id,provider" })
    .select("id")
    .single();
  const token = newSyncToken();
  await admin.from("health_sync_credentials").insert({ user_id: row.user_id, integration_id: integ!.id, token_hash: sha256(token), token_hint: token.slice(-4), device_label: body.device ?? "iPhone" });
  return ok({ token, message: "Paired with Point & Eat ✓" });
});
