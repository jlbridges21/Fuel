import "server-only";
import { randomBytes } from "crypto";
import { addDaysIso, todayIn } from "../dates";
import { serverEnv, stravaEnv } from "../env";
import { createAdminClient } from "../supabase/server";
import { decrypt, encrypt, sha256 } from "./crypto";
import { ingest, logSyncError, type WorkoutRow } from "./ingest";
import { grantedActivityScope, parseStravaActivity, stravaScopes, type StravaWorkout } from "./strava-map";

/**
 * Strava integration (official API v3, OAuth 2.0 + webhooks).
 *   Authorize: {OAUTH}/oauth/mobile/authorize (opens the Strava app on iPhone when installed)
 *   Token:     POST {OAUTH}/oauth/token   (access tokens last 6 h; refresh tokens may rotate)
 *   Revoke:    POST {OAUTH}/oauth/deauthorize
 *   Data:      GET {API}/athlete/activities?after&before&page&per_page   (SummaryActivity)
 *              GET {API}/activities/{id}                                 (DetailedActivity: calories, device)
 * Data rules followed here (Strava API Agreement & Policy, June 2026):
 *   - only the athlete's own activities, shown only to that athlete;
 *   - kept at most STRAVA_RETENTION_DAYS (default 7) and deleted on disconnect,
 *     deauthorization, activity deletion or loss of access;
 *   - never sent to any AI feature (see excludeStrava in health/context.ts).
 */
const TIMEOUT = 15_000;
const STATE_TTL_MIN = 15;
const DETAIL_BUDGET = 25; // detailed reads per sync (read limit: 100 per 15 min for the whole app)
const MAX_PAGES = 3;

export class StravaError extends Error {
  constructor(
    public kind: "not_configured" | "denied" | "scope" | "state" | "in_use" | "revoked" | "rate_limited" | "unavailable" | "unexpected",
    message: string,
  ) {
    super(message);
  }
}

interface Tokens {
  a: string; // access token
  r: string; // refresh token
  e: number; // access token expiry (epoch seconds)
  s: string; // granted scope
}

export interface StravaCapabilities {
  includePrivate?: boolean;
  scope?: "all" | "public";
  athleteFirstName?: string | null;
  lastFullSyncAt?: string;
  rateLimitedAt?: string | null;
}

export const redirectUri = () => `${serverEnv.appUrl.replace(/\/$/, "")}/api/strava/callback`;

async function http(url: string, init: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, cache: "no-store" });
  } catch {
    throw new StravaError("unavailable", "Couldn't reach Strava. Try again shortly.");
  } finally {
    clearTimeout(t);
  }
}

function requireConfig() {
  if (!stravaEnv.configured) throw new StravaError("not_configured", "Strava isn't available in Fuel yet.");
  return { clientId: stravaEnv.clientId!, clientSecret: stravaEnv.clientSecret! };
}

// ---------------------------------------------------------------- OAuth

/** Create a single-use state and the Strava authorization URL. */
export async function createAuthorizeUrl(userId: string, opts: { includePrivate: boolean; mobile: boolean }) {
  const { clientId } = requireConfig();
  const state = randomBytes(24).toString("base64url");
  const admin = createAdminClient();
  await admin.from("oauth_states").delete().eq("user_id", userId).eq("provider", "strava").is("used_at", null);
  const { error } = await admin.from("oauth_states").insert({
    user_id: userId,
    provider: "strava",
    state_hash: sha256(state),
    options: { includePrivate: opts.includePrivate },
    expires_at: new Date(Date.now() + STATE_TTL_MIN * 60_000).toISOString(),
  });
  if (error) throw error;
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(),
    response_type: "code",
    approval_prompt: "auto",
    scope: stravaScopes(opts.includePrivate),
    state,
  });
  return `${stravaEnv.oauthBase}/oauth/${opts.mobile ? "mobile/" : ""}authorize?${q}`;
}

async function tokenRequest(body: Record<string, string>) {
  const { clientId, clientSecret } = requireConfig();
  const res = await http(`${stravaEnv.oauthBase}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...body }),
  });
  if (res.status === 400 || res.status === 401) throw new StravaError("revoked", "Strava access was revoked or expired. Connect again.");
  if (res.status === 429) throw new StravaError("rate_limited", "Strava is limiting requests. Try again in 15 minutes.");
  if (!res.ok) throw new StravaError("unavailable", `Strava returned an error (${res.status}).`);
  const j = (await res.json().catch(() => null)) as { access_token?: string; refresh_token?: string; expires_at?: number; athlete?: { id?: number; firstname?: string } } | null;
  if (!j?.access_token || !j.refresh_token || typeof j.expires_at !== "number") throw new StravaError("unexpected", "Strava sent an unexpected response.");
  return j as { access_token: string; refresh_token: string; expires_at: number; athlete?: { id?: number; firstname?: string } };
}

/**
 * Finish the OAuth redirect. The user is identified by the single-use state
 * (created while signed in), so this also works when iOS returns from the
 * Strava app into a browser context without the Fuel session cookie.
 */
export async function completeAuthorization(params: { state: string | null; code: string | null; scope: string | null; error: string | null }) {
  requireConfig();
  if (!params.state) throw new StravaError("state", "This Strava link has expired. Start again from Fuel.");
  const admin = createAdminClient();
  const { data: st } = await admin.from("oauth_states").select("*").eq("state_hash", sha256(params.state)).eq("provider", "strava").maybeSingle();
  if (!st || st.used_at || new Date(st.expires_at).getTime() < Date.now()) throw new StravaError("state", "This Strava link has expired. Start again from Fuel.");
  await admin.from("oauth_states").update({ used_at: new Date().toISOString() }).eq("id", st.id).is("used_at", null);
  const userId: string = st.user_id;
  if (params.error || !params.code) throw Object.assign(new StravaError("denied", "Strava access wasn't granted."), { userId });
  const scope = grantedActivityScope(params.scope);
  if (!scope) throw Object.assign(new StravaError("scope", "Fuel needs permission to view your activities. Connect again and keep “View data about your activities” checked."), { userId });

  const tok = await tokenRequest({ code: params.code, grant_type: "authorization_code" });
  const athleteId = tok.athlete?.id ? String(tok.athlete.id) : null;
  if (!athleteId) throw new StravaError("unexpected", "Strava didn't identify the account.");

  const { data: other } = await admin.from("health_integrations").select("user_id").eq("provider", "strava").eq("external_account_id", athleteId).neq("status", "disconnected").neq("user_id", userId).maybeSingle();
  if (other) {
    await revokeToken(tok.access_token).catch(() => undefined);
    throw Object.assign(new StravaError("in_use", "That Strava account is already connected to a different Fuel account."), { userId });
  }

  const includePrivate = Boolean((st.options as { includePrivate?: boolean })?.includePrivate) && scope === "all";
  const tokens: Tokens = { a: tok.access_token, r: tok.refresh_token, e: tok.expires_at, s: params.scope ?? "" };
  const caps: StravaCapabilities = { includePrivate, scope, athleteFirstName: tok.athlete?.firstname ?? null };
  const now = new Date().toISOString();
  const { error } = await admin.from("health_integrations").upsert(
    {
      user_id: userId,
      provider: "strava",
      method: "oauth",
      status: "connected",
      encrypted_credentials: encrypt(JSON.stringify(tokens)),
      credential_expires_at: null,
      external_account_id: athleteId,
      capabilities: caps,
      last_error: null,
      updated_at: now,
    },
    { onConflict: "user_id,provider" },
  );
  if (error) throw error;
  return { userId };
}

async function revokeToken(accessToken: string) {
  await http(`${stravaEnv.oauthBase}/oauth/deauthorize`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ access_token: accessToken }),
  });
}

type Integration = { id: string; user_id: string; status: string; external_account_id?: string | null; encrypted_credentials: string | null; capabilities: StravaCapabilities | null; last_attempt_at: string | null; last_success_at: string | null };

async function loadIntegration(userId: string): Promise<Integration | null> {
  const { data } = await createAdminClient().from("health_integrations").select("id, user_id, status, external_account_id, encrypted_credentials, capabilities, last_attempt_at, last_success_at").eq("user_id", userId).eq("provider", "strava").maybeSingle();
  return data as Integration | null;
}

/** A valid access token, refreshing (and persisting any rotated refresh token) when close to expiry. */
async function accessToken(integ: Integration): Promise<string> {
  if (!integ.encrypted_credentials) throw new StravaError("revoked", "Strava isn't connected.");
  const t = JSON.parse(decrypt(integ.encrypted_credentials)) as Tokens;
  if (t.e - Date.now() / 1000 > 600) return t.a;
  const tok = await tokenRequest({ grant_type: "refresh_token", refresh_token: t.r });
  const next: Tokens = { a: tok.access_token, r: tok.refresh_token, e: tok.expires_at, s: t.s };
  const enc = encrypt(JSON.stringify(next));
  await createAdminClient().from("health_integrations").update({ encrypted_credentials: enc, updated_at: new Date().toISOString() }).eq("id", integ.id);
  integ.encrypted_credentials = enc;
  return next.a;
}

async function getJson(token: string, path: string): Promise<unknown> {
  const res = await http(`${stravaEnv.apiBase}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  if (res.status === 401) throw new StravaError("revoked", "Strava access was revoked. Connect again.");
  if (res.status === 429) throw new StravaError("rate_limited", "Strava is limiting requests. Fuel will try again later.");
  if (res.status === 404 || res.status === 403) return null; // deleted, or no longer visible to Fuel
  if (!res.ok) throw new StravaError("unavailable", `Strava returned an error (${res.status}).`);
  return res.json().catch(() => null);
}

// ---------------------------------------------------------------- sync

export const backfillDays = () => Math.min(30, stravaEnv.retentionDays);

const retainUntil = (startedAt: string) => new Date(new Date(startedAt).getTime() + stravaEnv.retentionDays * 86_400_000).toISOString();

function toRow(w: StravaWorkout): WorkoutRow {
  return {
    external_id: w.external_id,
    local_date: w.local_date,
    activity: w.activity,
    started_at: w.started_at,
    duration_min: w.duration_min,
    distance_km: w.distance_km,
    calories: w.calories,
    meta: { ...w.meta },
    retain_until: retainUntil(w.started_at),
  };
}

const allowed = (w: StravaWorkout, caps: StravaCapabilities) => !w.meta.private || (caps.includePrivate === true && caps.scope === "all");
const withinRetention = (w: StravaWorkout) => new Date(retainUntil(w.started_at)).getTime() > Date.now();

/** Sync one athlete's recent Strava activities. */
export async function syncStrava(userId: string, days = 3) {
  requireConfig();
  const admin = createAdminClient();
  const integ = await loadIntegration(userId);
  if (!integ || integ.status === "disconnected" || !integ.encrypted_credentials) throw new StravaError("revoked", "Strava isn't connected.");
  const caps = (integ.capabilities ?? {}) as StravaCapabilities;
  const { data: profile } = await admin.from("profiles").select("timezone").eq("id", userId).single();
  const tz = profile?.timezone ?? "UTC";
  await admin.from("health_integrations").update({ last_attempt_at: new Date().toISOString() }).eq("id", integ.id);
  try {
    const token = await accessToken(integ);
    const span = Math.min(Math.max(1, days), backfillDays());
    const startDate = addDaysIso(todayIn(tz), -(span - 1));
    // A day of slack on each side covers time zones; rows are filtered by their local date by ingest.
    const after = Math.floor(new Date(`${startDate}T00:00:00Z`).getTime() / 1000) - 86_400;
    const listed: StravaWorkout[] = [];
    let complete = false;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const j = await getJson(token, `/athlete/activities?after=${after}&page=${page}&per_page=100`);
      const rows = Array.isArray(j) ? j : [];
      for (const r of rows) {
        const w = parseStravaActivity(r);
        if (w) listed.push(w);
      }
      if (rows.length < 100) {
        complete = true;
        break;
      }
    }

    // Detailed reads add calories and device; only for new rows or ones still on an estimate.
    const keep = listed.filter((w) => allowed(w, caps) && withinRetention(w));
    const { data: existing } = await admin.from("exercise_entries").select("id, external_id, calories_source, local_date, source_meta").eq("user_id", userId).eq("source", "strava");
    const byExt = new Map((existing ?? []).map((e) => [e.external_id as string, e]));
    let budget = DETAIL_BUDGET;
    const detailed: StravaWorkout[] = [];
    for (const w of keep) {
      const ex = byExt.get(w.external_id);
      const needsDetail = !ex || (ex.calories_source !== "imported" && !(ex.source_meta as { detailed?: boolean } | null)?.detailed);
      if (needsDetail && budget > 0) {
        budget--;
        const d = parseStravaActivity(await getJson(token, `/activities/${w.external_id}`));
        if (d && allowed(d, caps)) detailed.push(d);
        else if (!d) continue; // gone between list and detail
      } else detailed.push(w);
    }

    const res = await ingest({ userId, provider: "strava", integrationId: integ.id, timezone: tz, snapshotAt: new Date(), days: [], workouts: detailed.map(toRow) });

    // Activities in the synced window that Strava no longer returns were deleted or made private → remove them.
    let removed = 0;
    if (complete) {
      const seen = new Set(keep.map((w) => w.external_id));
      const stale = (existing ?? []).filter((e) => e.local_date >= startDate && !seen.has(e.external_id as string)).map((e) => e.id);
      if (stale.length) {
        await admin.from("exercise_entries").delete().in("id", stale).eq("user_id", userId);
        removed = stale.length;
      }
    }
    await admin
      .from("health_integrations")
      .update({ capabilities: { ...caps, lastFullSyncAt: new Date().toISOString(), rateLimitedAt: null } })
      .eq("id", integ.id);
    return { records: res.records, removed };
  } catch (e) {
    const err = e instanceof StravaError ? e : new StravaError("unexpected", "Strava sync failed.");
    await logSyncError(userId, integ.id, "strava", err.message);
    if (err.kind === "revoked") await admin.from("health_integrations").update({ status: "error" }).eq("id", integ.id);
    if (err.kind === "rate_limited") await admin.from("health_integrations").update({ capabilities: { ...caps, rateLimitedAt: new Date().toISOString() } }).eq("id", integ.id);
    throw err;
  }
}

// ---------------------------------------------------------------- deletion

/**
 * Delete Fuel Run data derived from Strava workouts: results, and the personal
 * records and benchmarks built from them. Fuel Run no longer reads Strava data
 * (API Policy §5.3 bars derived data from AI features, which Fuel Run uses), so
 * any such rows are leftovers and are removed. Without a user id, all users.
 */
export async function deleteStravaRunResults(userId?: string) {
  const admin = createAdminClient();
  let q = admin.from("workout_results").select("id").eq("source", "strava").limit(1000);
  if (userId) q = q.eq("user_id", userId);
  const { data } = await q;
  const ids = (data ?? []).map((r) => r.id as string);
  if (!ids.length) return 0;
  await admin.from("personal_records").delete().in("result_id", ids);
  await admin.from("runner_benchmarks").delete().in("result_id", ids);
  await admin.from("races").update({ result_id: null }).in("result_id", ids);
  await admin.from("workout_results").delete().in("id", ids); // splits and feedback cascade
  return ids.length;
}

/** Remove every Strava-derived record for a user (disconnect, deauthorization, account deletion). */
export async function deleteStravaData(userId: string) {
  const admin = createAdminClient();
  const { count } = await admin.from("exercise_entries").delete({ count: "exact" }).eq("user_id", userId).eq("source", "strava");
  await deleteStravaRunResults(userId);
  return count ?? 0;
}

/** Disconnect: revoke Fuel's access at Strava (best effort), then delete all Strava data immediately. */
export async function disconnectStrava(userId: string, opts: { revoke: boolean } = { revoke: true }) {
  const admin = createAdminClient();
  const integ = await loadIntegration(userId);
  if (integ?.encrypted_credentials && opts.revoke && stravaEnv.configured) {
    try {
      await revokeToken(await accessToken(integ));
    } catch {
      /* already revoked or unreachable; local deletion still happens */
    }
  }
  const deleted = await deleteStravaData(userId);
  const now = new Date().toISOString();
  if (integ) {
    if (integ.external_account_id) await admin.from("strava_webhook_events").delete().eq("owner_id", integ.external_account_id);
    await admin.from("health_integrations").update({ status: "disconnected", encrypted_credentials: null, external_account_id: null, capabilities: {}, last_error: null, updated_at: now }).eq("id", integ.id);
  }
  // A Strava primary source would now have no data; fall back to workout-based tracking from today.
  const { data: profile } = await admin.from("profiles").select("timezone").eq("id", userId).single();
  const { data: versions } = await admin.from("activity_settings").select("*").eq("user_id", userId).order("effective_from", { ascending: false }).limit(1);
  const cur = versions?.[0];
  if (cur?.primary_source === "strava") {
    const { id: _id, created_at: _c, ...rest } = cur;
    void _id;
    void _c;
    await admin.from("activity_settings").upsert({ ...rest, effective_from: todayIn(profile?.timezone ?? "UTC"), primary_source: "manual", mode: cur.mode === "wearable" ? "manual" : cur.mode }, { onConflict: "user_id,effective_from" });
  }
  return { deleted };
}

/** Daily: delete Strava rows past the retention window. */
export async function purgeExpiredStrava() {
  const { count } = await createAdminClient().from("exercise_entries").delete({ count: "exact" }).eq("source", "strava").lt("retain_until", new Date().toISOString());
  await deleteStravaRunResults();
  return count ?? 0;
}

// ---------------------------------------------------------------- webhooks

export interface StravaEvent {
  object_type: "activity" | "athlete";
  object_id: number | string;
  aspect_type: "create" | "update" | "delete";
  owner_id: number | string;
  subscription_id?: number | string;
  event_time: number;
  updates?: Record<string, unknown>;
}

export function isStravaEvent(b: unknown): b is StravaEvent {
  if (!b || typeof b !== "object") return false;
  const o = b as Record<string, unknown>;
  return (
    (o.object_type === "activity" || o.object_type === "athlete") &&
    (o.aspect_type === "create" || o.aspect_type === "update" || o.aspect_type === "delete") &&
    (typeof o.object_id === "number" || typeof o.object_id === "string") &&
    (typeof o.owner_id === "number" || typeof o.owner_id === "string") &&
    typeof o.event_time === "number"
  );
}

type EventRow = { id: number; owner_id: string; object_type: string; object_id: string; aspect_type: string; updates: Record<string, unknown>; attempts: number };

async function handleEvent(ev: EventRow) {
  const admin = createAdminClient();
  const { data: integ } = await admin.from("health_integrations").select("id, user_id, status, encrypted_credentials, capabilities, last_attempt_at, last_success_at").eq("provider", "strava").eq("external_account_id", ev.owner_id).neq("status", "disconnected").maybeSingle();
  if (!integ) return "no_user";
  const userId = integ.user_id as string;

  if (ev.object_type === "athlete") {
    // The athlete revoked Fuel in Strava settings → delete everything now.
    if (String(ev.updates?.authorized) === "false") {
      await disconnectStrava(userId, { revoke: false });
      return "deauthorized";
    }
    return "ignored";
  }
  if (ev.aspect_type === "delete") {
    await admin.from("exercise_entries").delete().eq("user_id", userId).eq("source", "strava").eq("external_id", ev.object_id);
    await deleteStravaRunResults(userId);
    return "deleted";
  }
  // create / update (title, type, privacy): read the activity again.
  const token = await accessToken(integ as Integration);
  const w = parseStravaActivity(await getJson(token, `/activities/${ev.object_id}`));
  const caps = (integ.capabilities ?? {}) as StravaCapabilities;
  if (!w || !allowed(w, caps) || !withinRetention(w)) {
    await admin.from("exercise_entries").delete().eq("user_id", userId).eq("source", "strava").eq("external_id", ev.object_id);
    return "removed";
  }
  const { data: profile } = await admin.from("profiles").select("timezone").eq("id", userId).single();
  await ingest({ userId, provider: "strava", integrationId: integ.id, timezone: profile?.timezone ?? "UTC", snapshotAt: new Date(), days: [], workouts: [toRow(w)] });
  return "upserted";
}

/** Process queued webhook events (oldest first). Safe to call from several places. */
export async function processStravaEvents(opts: { ownerId?: string; limit?: number } = {}) {
  if (!stravaEnv.configured) return { processed: 0, failed: 0 };
  const admin = createAdminClient();
  let q = admin.from("strava_webhook_events").select("id, owner_id, object_type, object_id, aspect_type, updates, attempts").is("processed_at", null).lt("attempts", 5).order("received_at").limit(opts.limit ?? 20);
  if (opts.ownerId) q = q.eq("owner_id", opts.ownerId);
  const { data } = await q;
  let processed = 0;
  let failed = 0;
  for (const ev of (data ?? []) as EventRow[]) {
    // Claim the row so a parallel run skips it.
    const { data: claimed } = await admin.from("strava_webhook_events").update({ attempts: ev.attempts + 1 }).eq("id", ev.id).eq("attempts", ev.attempts).is("processed_at", null).select("id");
    if (!claimed?.length) continue;
    try {
      await handleEvent(ev);
      await admin.from("strava_webhook_events").update({ processed_at: new Date().toISOString(), last_error: null }).eq("id", ev.id);
      processed++;
    } catch (e) {
      failed++;
      await admin.from("strava_webhook_events").update({ last_error: (e instanceof Error ? e.message : "failed").slice(0, 200) }).eq("id", ev.id);
      if (e instanceof StravaError && e.kind === "rate_limited") break;
    }
  }
  // Processed events are only routing data; keep a short history for troubleshooting.
  await admin.from("strava_webhook_events").delete().lt("received_at", new Date(Date.now() - 3 * 86_400_000).toISOString());
  return { processed, failed };
}

// ---------------------------------------------------------------- webhook subscription (owner setup)

export async function webhookSubscription(action: "view" | "create" | "delete", id?: string) {
  const { clientId, clientSecret } = requireConfig();
  const base = `${stravaEnv.apiBase}/push_subscriptions`;
  if (action === "view") {
    const res = await http(`${base}?${new URLSearchParams({ client_id: clientId, client_secret: clientSecret })}`, { method: "GET" });
    return { status: res.status, body: await res.json().catch(() => null) };
  }
  if (action === "delete") {
    const res = await http(`${base}/${encodeURIComponent(id ?? "")}?${new URLSearchParams({ client_id: clientId, client_secret: clientSecret })}`, { method: "DELETE" });
    return { status: res.status, body: null };
  }
  const res = await http(base, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, callback_url: `${serverEnv.appUrl.replace(/\/$/, "")}/api/strava/webhook`, verify_token: stravaEnv.webhookVerifyToken! }),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
