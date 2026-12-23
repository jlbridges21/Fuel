import { z } from "zod";
import { handler, HttpError, ok } from "@/lib/api";
import { addDaysIso, isValidTimeZone, todayIn } from "@/lib/dates";
import { extractSyncToken, sha256 } from "@/lib/health/crypto";
import { activityFromName } from "@/lib/activity/exercise";
import { dayRowSchema, ingest, type DayRow, type WorkoutRow } from "@/lib/health/ingest";
import { createAdminClient } from "@/lib/supabase/server";

const MAX_BYTES = 64_000;
const num = z.preprocess((v) => (v === "" || v === null || v === undefined ? null : typeof v === "string" ? Number(v.replace(/,/g, "")) : v), z.number().finite().nullable());

/** Versioned payload from the Point & Eat Health Sync Shortcut (v1). Unknown metrics are null, never zero. */
const payloadSchema = z.object({
  version: z.coerce.number().int().min(1).max(1).default(1),
  timezone: z.string().max(64).optional(),
  sent_at: z.string().max(40).optional(),
  energy_unit: z.enum(["kcal", "Cal", "cal", "kJ"]).default("kcal"),
  // Default to the user's Point & Eat unit setting (matches their iPhone Health units in most cases).
  distance_unit: z.enum(["km", "mi", "m"]).optional(),
  weight_unit: z.enum(["kg", "lb"]).optional(),
  days: z.array(dayRowSchema).max(40).optional(),
  // Flat single-day form (simplest for Shortcuts)
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  active_kcal: num.optional(),
  resting_kcal: num.optional(),
  steps: num.optional(),
  exercise_min: num.optional(),
  distance: num.optional(),
  weight: num.optional(),
  // Optional previous-day values (catches late Apple Watch updates)
  yesterday_active_kcal: num.optional(),
  yesterday_resting_kcal: num.optional(),
  yesterday_steps: num.optional(),
  device: z.string().max(60).optional(),
  // Optional individual workouts (Find Health Samples → Workouts). Each counted once with manual entries.
  workouts: z
    .array(
      z.object({
        id: z.string().max(100).optional(),
        type: z.string().max(80),
        start: z.string().max(40),
        end: z.string().max(40).optional(),
        duration_min: num.optional(),
        distance: num.optional(),
        active_kcal: num.optional(),
      }),
    )
    .max(50)
    .optional(),
});

/**
 * Health sync endpoint. Authenticated ONLY by a restricted sync token
 * (Authorization: Bearer fhs_…, or a "key" field in the JSON body). The user is resolved from the token; any
 * user id in the payload is ignored. Token can only write activity data.
 */
export const POST = handler(async (req: Request) => {
  // Read the body before any early rejection: if we answer without consuming
  // the upload, iOS Shortcuts reports "The network connection was lost"
  // instead of showing our error message.
  const text = await req.text();
  // The key may come in the Authorization header or as a "key" field in the
  // JSON body (simpler in Shortcuts: no custom headers to mistype).
  const token = extractSyncToken(req.headers.get("authorization")) ?? (text.length <= MAX_BYTES ? extractSyncToken(text) : null);
  if (!token) throw new HttpError(401, "unauthorized", "Missing or invalid Point & Eat sync key. Run setup again from Point & Eat → Integrations.");
  if (text.length > MAX_BYTES) throw new HttpError(413, "too_large", "Sync data too large.");
  const admin = createAdminClient();
  const { data: cred } = await admin.from("health_sync_credentials").select("id, user_id, integration_id, revoked_at").eq("token_hash", sha256(token)).maybeSingle();
  if (!cred || cred.revoked_at) throw new HttpError(401, "revoked", "This shortcut is no longer connected. If you use the Point & Eat iPhone app, it syncs Apple Health for you and you can delete the shortcut. Otherwise set up Apple Health again in Point & Eat.");

  const { count } = await admin.from("health_sync_logs").select("id", { count: "exact", head: true }).eq("integration_id", cred.integration_id).gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString());
  if ((count ?? 0) >= 30) throw new HttpError(429, "rate_limited", "Syncing too often. Try again in a few minutes.");

  let json: unknown;
  try {
    json = JSON.parse(text || "{}");
  } catch {
    throw new HttpError(400, "bad_json", "Sync data wasn't valid JSON.");
  }
  const parsed = payloadSchema.safeParse(json);
  if (!parsed.success) {
    await admin.from("health_sync_logs").insert({ user_id: cred.user_id, integration_id: cred.integration_id, provider: "apple_health", status: "rejected", error: "invalid payload" });
    throw new HttpError(400, "invalid", "Sync data was incomplete. Update the Point & Eat Health Sync shortcut.");
  }
  const p = parsed.data;
  const { data: profile } = await admin.from("profiles").select("timezone, status, units").eq("id", cred.user_id).single();
  if (!profile || profile.status !== "active") throw new HttpError(403, "disabled", "This Point & Eat account is disabled.");
  const tz = p.timezone && isValidTimeZone(p.timezone) ? p.timezone : profile.timezone;
  const distUnit = p.distance_unit ?? (profile.units === "imperial" ? "mi" : "km");
  const weightUnit = p.weight_unit ?? (profile.units === "imperial" ? "lb" : "kg");
  const today = todayIn(tz);
  const energy = (v: number | null | undefined) => (v === null || v === undefined ? null : p.energy_unit === "kJ" ? v / 4.184 : v);
  const dist = (v: number | null | undefined) => (v === null || v === undefined ? null : distUnit === "mi" ? v * 1.609344 : distUnit === "m" ? v / 1000 : v);

  const days: DayRow[] = (p.days ?? []).map((d) => ({ ...d, active_kcal: energy(d.active_kcal), resting_kcal: energy(d.resting_kcal), total_kcal: energy(d.total_kcal), distance_km: dist(d.distance_km) }));
  if (p.active_kcal !== undefined || p.steps !== undefined) {
    const date = p.date ?? today;
    days.push({ date, active_kcal: energy(p.active_kcal), resting_kcal: energy(p.resting_kcal), steps: p.steps ?? null, exercise_min: p.exercise_min ?? null, distance_km: dist(p.distance), metadata: { device: p.device ?? null } });
  }
  if (p.yesterday_active_kcal !== undefined && p.yesterday_active_kcal !== null) {
    days.push({ date: addDaysIso(p.date ?? today, -1), active_kcal: energy(p.yesterday_active_kcal), resting_kcal: energy(p.yesterday_resting_kcal), steps: p.yesterday_steps ?? null });
  }
  const workouts: WorkoutRow[] = [];
  for (const w of p.workouts ?? []) {
    const start = new Date(w.start);
    if (Number.isNaN(start.getTime())) continue;
    const end = w.end ? new Date(w.end) : null;
    const dur = w.duration_min ?? (end && !Number.isNaN(end.getTime()) ? (end.getTime() - start.getTime()) / 60_000 : null);
    workouts.push({ external_id: w.id || `ah-${start.toISOString()}-${w.type}`.slice(0, 100), activity: activityFromName(w.type), started_at: start.toISOString(), duration_min: dur !== null && dur > 0 ? dur : null, distance_km: dist(w.distance), calories: energy(w.active_kcal) });
  }
  if (!days.length && !workouts.length) throw new HttpError(400, "empty", "No activity data was sent. Check Health permissions for Shortcuts.");
  for (const d of days) d.total_kcal = d.total_kcal ?? (d.active_kcal !== null && d.active_kcal !== undefined && d.resting_kcal !== null && d.resting_kcal !== undefined ? d.active_kcal + d.resting_kcal : null);

  let sent = p.sent_at ? new Date(p.sent_at) : new Date();
  if (Number.isNaN(sent.getTime()) || sent > new Date()) sent = new Date();
  const weights =
    p.weight && p.weight > 0
      ? [{ external_id: `ah-${today}-${Math.round(p.weight * 10)}`, measured_at: sent.toISOString(), weight_kg: weightUnit === "lb" ? p.weight / 2.2046226218 : p.weight }]
      : [];

  const res = await ingest({ userId: cred.user_id, provider: "apple_health", integrationId: cred.integration_id, timezone: tz, snapshotAt: sent, days, weights, workouts });
  await admin.from("health_sync_credentials").update({ last_used_at: new Date().toISOString() }).eq("id", cred.id);
  const todayRow = days.find((d) => d.date === today);
  const kcal = todayRow?.active_kcal;
  return ok({ ok: true, records: res.records, message: kcal !== null && kcal !== undefined ? `Point & Eat synced ✓ ${Math.round(kcal)} active calories today` : "Point & Eat synced ✓" });
});
