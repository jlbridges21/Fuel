import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError, check, logAppError } from "../../api";
import { opsEnv } from "../../env";
import { track } from "../../events";
import { createAdminClient } from "../../supabase/server";
import { getOpsSettings } from "../state";
import { UUID_RE, candidateUserIds, mapRevenueCatEvent } from "./mapper";
import { mapSubscriberSnapshot, type V1SubscriberResponse } from "./snapshot";
import type { MapContext, MappedEvent, PeriodType, RcEvent, RcWebhookBody } from "./types";

/** Statuses that still give the user access (when the period hasn't ended). */
const ENTITLED_STATUSES = ["active", "trialing", "in_grace", "cancelled_pending"];

type Plan = "trial" | "monthly" | "annual" | "comp";

/** First candidate app user id that is one of our profiles, or null. */
export async function resolveUserId(e: RcEvent, admin: SupabaseClient = createAdminClient()): Promise<string | null> {
  const ids = candidateUserIds(e);
  if (!ids.length) return null;
  const rows = check(await admin.from("profiles").select("id").in("id", ids)) as Array<{ id: string }>;
  const found = new Set(rows.map((r) => r.id.toLowerCase()));
  return ids.find((id) => found.has(id)) ?? null;
}

/**
 * Set profiles.plan from the user's subscriptions. `desired` is what the event
 * implies; another still-entitled subscription wins over "trial", and annual
 * wins over monthly. A 'comp' profile is never changed. trial_scan_limit is
 * never touched (the trial stays used).
 */
export async function reconcilePlan(admin: SupabaseClient, userId: string, desired: "monthly" | "annual" | "trial" | null): Promise<{ before: Plan | null; after: Plan | null }> {
  const prof = check(await admin.from("profiles").select("plan").eq("id", userId).maybeSingle()) as { plan: Plan } | null;
  if (!prof) return { before: null, after: null };
  if (prof.plan === "comp") return { before: "comp", after: "comp" };
  const subs = check(
    await admin.from("subscriptions").select("billing_period, current_period_end").eq("user_id", userId).in("status", ENTITLED_STATUSES),
  ) as Array<{ billing_period: string | null; current_period_end: string | null }>;
  const now = Date.now();
  const live = subs.filter((s) => !s.current_period_end || Date.parse(s.current_period_end) > now);
  const periods = live.map((s) => (s.billing_period === "monthly" || s.billing_period === "weekly" ? "monthly" : "annual"));
  if (desired && desired !== "trial") periods.push(desired);
  let target: Plan;
  if (periods.includes("annual")) target = "annual";
  else if (periods.includes("monthly")) target = "monthly";
  else if (desired === "trial") target = "trial";
  else return { before: prof.plan, after: prof.plan };
  if (target === prof.plan) return { before: prof.plan, after: prof.plan };
  check(await admin.from("profiles").update({ plan: target, plan_updated_at: new Date().toISOString(), plan_updated_by: null }).eq("id", userId).neq("plan", "comp"));
  return { before: prof.plan, after: target };
}

async function loadContext(admin: SupabaseClient, e: RcEvent, userId: string): Promise<MapContext> {
  const probe = mapRevenueCatEvent(e, { app_store: 0, play_store: 0, stripe: 0, other: 0 });
  const env = probe.environment;
  const [prof, prior, existing] = await Promise.all([
    admin.from("profiles").select("plan").eq("id", userId).maybeSingle(),
    admin.from("revenue_transactions").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("environment", env).eq("is_refund", false).gt("gross_usd", 0).neq("rc_event_id", e.id),
    probe.subscription
      ? admin.from("subscriptions").select("period_type, price_usd").eq("store", probe.subscription.store).eq("original_transaction_id", probe.subscription.original_transaction_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  const sub = existing.data as { period_type: PeriodType; price_usd: number | null } | null;
  return {
    currentPlan: (prof.data as { plan?: string } | null)?.plan ?? null,
    hasPriorPaid: (prior.count ?? 0) > 0,
    previousPeriodType: sub?.period_type ?? null,
    lastPriceUsd: sub?.price_usd !== null && sub?.price_usd !== undefined ? Number(sub.price_usd) : null,
  };
}

export interface ApplyResult {
  mapped: MappedEvent;
  subscriptionId: string | null;
  plan: { before: Plan | null; after: Plan | null } | null;
  eventsTracked: number;
}

/** Move a TRANSFER's subscriptions and transactions to the new owner and fix both users' plans. */
async function applyTransfer(admin: SupabaseClient, mapped: MappedEvent, toUser: string): Promise<void> {
  const fromIds = (mapped.transfer?.from ?? []).map((s) => s.toLowerCase()).filter((s) => UUID_RE.test(s) && s !== toUser);
  if (fromIds.length) {
    check(await admin.from("subscriptions").update({ user_id: toUser }).in("user_id", fromIds));
    check(await admin.from("revenue_transactions").update({ user_id: toUser }).in("user_id", fromIds));
    const existing = check(await admin.from("profiles").select("id").in("id", fromIds)) as Array<{ id: string }>;
    for (const p of existing) await reconcilePlan(admin, p.id, "trial");
  }
  await reconcilePlan(admin, toUser, null);
}

/** Apply one RevenueCat event for a known user. Idempotent (unique keys everywhere). Throws on DB errors. */
export async function applyRevenueCatEvent(e: RcEvent, userId: string): Promise<ApplyResult> {
  const admin = createAdminClient();
  const settings = await getOpsSettings();
  const ctx = await loadContext(admin, e, userId);
  const mapped = mapRevenueCatEvent(e, settings.storeFees, ctx);
  const result: ApplyResult = { mapped, subscriptionId: null, plan: null, eventsTracked: 0 };
  if (mapped.action === "store_only") return result;

  if (mapped.transfer) {
    await applyTransfer(admin, mapped, userId);
    return result;
  }

  if (mapped.subscription) {
    const row = check(
      await admin
        .from("subscriptions")
        .upsert({ ...mapped.subscription, user_id: userId }, { onConflict: "store,original_transaction_id" })
        .select("id")
        .single(),
    ) as { id: string };
    result.subscriptionId = row.id;
  } else if (mapped.transaction) {
    // e.g. a refund for a subscription we stored under another key: link by product.
    const found = await admin.from("subscriptions").select("id").eq("user_id", userId).eq("product_id", mapped.transaction.product_id ?? "").order("updated_at", { ascending: false }).limit(1).maybeSingle();
    result.subscriptionId = (found.data as { id: string } | null)?.id ?? null;
  }

  if (mapped.transaction) {
    check(
      await admin
        .from("revenue_transactions")
        .upsert({ ...mapped.transaction, user_id: userId, subscription_id: result.subscriptionId }, { onConflict: "rc_event_id", ignoreDuplicates: true }),
    );
  }

  if (mapped.planChange) result.plan = await reconcilePlan(admin, userId, mapped.planChange.to);

  for (const ev of mapped.events) {
    if (await track(userId, ev.name, ev.props, { source: "revenuecat", occurredAt: ev.occurredAt, dedupeKey: ev.dedupeKey })) result.eventsTracked++;
  }
  return result;
}

export interface IngestResult {
  status: "duplicate" | "stored" | "processed" | "error";
  matched: boolean;
  userId: string | null;
  error?: string;
}

const isoMs = (ms: unknown): string | null => (typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null);

/**
 * Store a webhook payload (idempotent on event id), match it to a profile and
 * apply it. Never throws for processing errors: they are written to
 * revenuecat_events.error so RevenueCat isn't asked to retry forever.
 */
export async function ingestRevenueCatWebhook(body: RcWebhookBody): Promise<IngestResult> {
  const admin = createAdminClient();
  const e = body.event;
  const userId = await resolveUserId(e, admin);
  const type = String(e.type ?? "UNKNOWN").toUpperCase().slice(0, 60);
  const inserted = check(
    await admin
      .from("revenuecat_events")
      .upsert(
        {
          id: e.id,
          type,
          app_user_id: typeof e.app_user_id === "string" ? e.app_user_id.slice(0, 200) : null,
          user_id: userId,
          matched: userId !== null,
          environment: typeof e.environment === "string" ? e.environment.toUpperCase().slice(0, 20) : null,
          payload: body,
          event_at: isoMs(e.event_timestamp_ms),
        },
        { onConflict: "id", ignoreDuplicates: true },
      )
      .select("id"),
  ) as Array<{ id: string }>;
  if (!inserted.length) return { status: "duplicate", matched: userId !== null, userId };

  if (type === "TEST") {
    await admin.from("revenuecat_events").update({ processed_at: new Date().toISOString() }).eq("id", e.id);
    return { status: "processed", matched: userId !== null, userId };
  }
  if (!userId) return { status: "stored", matched: false, userId: null };
  return processEvent(admin, e, userId);
}

async function processEvent(admin: SupabaseClient, e: RcEvent, userId: string): Promise<IngestResult> {
  try {
    const r = await applyRevenueCatEvent(e, userId);
    const note = r.mapped.notes.length ? r.mapped.notes.join(" ").slice(0, 500) : null;
    await admin.from("revenuecat_events").update({ processed_at: new Date().toISOString(), error: note && r.mapped.action === "store_only" ? note : null }).eq("id", e.id);
    return { status: "processed", matched: true, userId };
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    await admin.from("revenuecat_events").update({ error: msg }).eq("id", e.id);
    await logAppError("app", `RevenueCat event ${String(e.type)} failed to apply`, { userId, detail: { event_id: e.id, error: msg } });
    return { status: "error", matched: true, userId, error: msg };
  }
}

/** Attach a stored (usually unmatched) event to a user and apply it again. */
export async function matchStoredEvent(eventId: string, userId: string): Promise<{ before: { user_id: string | null; matched: boolean }; result: IngestResult }> {
  const admin = createAdminClient();
  const row = check(await admin.from("revenuecat_events").select("id, user_id, matched, payload").eq("id", eventId).maybeSingle()) as {
    id: string;
    user_id: string | null;
    matched: boolean;
    payload: RcWebhookBody;
  } | null;
  if (!row) throw new HttpError(404, "not_found", "That RevenueCat event wasn't found.");
  const prof = check(await admin.from("profiles").select("id").eq("id", userId).maybeSingle());
  if (!prof) throw new HttpError(404, "not_found", "That user wasn't found.");
  check(await admin.from("revenuecat_events").update({ user_id: userId, matched: true, error: null }).eq("id", eventId));
  const e = row.payload?.event;
  if (!e || String(e.type).toUpperCase() === "TEST") {
    await admin.from("revenuecat_events").update({ processed_at: new Date().toISOString() }).eq("id", eventId);
    return { before: { user_id: row.user_id, matched: row.matched }, result: { status: "processed", matched: true, userId } };
  }
  const result = await processEvent(admin, e, userId);
  return { before: { user_id: row.user_id, matched: row.matched }, result };
}

export interface SyncResult {
  subscriptions: number;
  planBefore: Plan | null;
  planAfter: Plan | null;
  activeEntitlements: string[];
  note?: string;
}

/**
 * Re-pull one user's subscriber record from RevenueCat (REST v1) and update
 * their subscriptions and plan. Never writes revenue (that only comes from
 * webhook transactions).
 */
export async function syncSubscriber(userId: string): Promise<SyncResult> {
  const key = opsEnv.revenuecatApiKey;
  if (!key) throw new HttpError(400, "not_configured", "Add REVENUECAT_API_KEY to enable Sync now.");
  let res: Response;
  try {
    res = await fetch(`${opsEnv.revenuecatApiBase}/v1/subscribers/${encodeURIComponent(userId)}`, {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new HttpError(502, "revenuecat_unreachable", "Couldn't reach RevenueCat. Try again in a minute.");
  }
  if (!res.ok) throw new HttpError(502, "revenuecat_error", `RevenueCat returned ${res.status}.`);
  const json = (await res.json().catch(() => ({}))) as V1SubscriberResponse;
  const snap = mapSubscriberSnapshot(json);
  const admin = createAdminClient();

  const existing = check(await admin.from("subscriptions").select("store, product_id, original_transaction_id").eq("user_id", userId)) as Array<{ store: string; product_id: string; original_transaction_id: string }>;
  for (const r of snap.rows) {
    const match = existing.find((x) => x.store === r.patch.store && x.product_id === r.patch.product_id);
    check(
      await admin
        .from("subscriptions")
        .upsert({ ...r.patch, original_transaction_id: match?.original_transaction_id ?? r.fallbackOriginalTransactionId, user_id: userId }, { onConflict: "store,original_transaction_id" }),
    );
  }

  const hasRecord = snap.rows.length > 0 || snap.activeEntitlements.length > 0;
  if (!hasRecord) {
    const prof = check(await admin.from("profiles").select("plan").eq("id", userId).maybeSingle()) as { plan: Plan } | null;
    return { subscriptions: 0, planBefore: prof?.plan ?? null, planAfter: prof?.plan ?? null, activeEntitlements: [], note: "RevenueCat has no purchases for this user; plan left unchanged." };
  }
  const plan = await reconcilePlan(admin, userId, snap.plan);
  return { subscriptions: snap.rows.length, planBefore: plan.before, planAfter: plan.after, activeEntitlements: snap.activeEntitlements };
}

