import "server-only";
import { z } from "zod";
import { createAdminClient } from "../../supabase/server";

/**
 * List queries for Billing (subscriptions, transactions, RevenueCat events).
 * Shared by /api/ops/billing/* and usable by User 360 (pass user_id).
 */

const like = (t: string) => t.replace(/[%_\\,()]/g, " ").trim();

export const subscriptionFilters = z.object({
  status: z.enum(["trialing", "active", "in_grace", "billing_issue", "cancelled_pending", "expired", "refunded", "paused"]).optional(),
  store: z.enum(["app_store", "play_store", "stripe", "promotional", "amazon", "mac_app_store", "other"]).optional(),
  billing_period: z.enum(["monthly", "annual", "weekly", "lifetime", "other"]).optional(),
  environment: z.enum(["PRODUCTION", "SANDBOX", "all"]).default("PRODUCTION"),
  user_id: z.string().uuid().optional(),
  q: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  format: z.string().optional(),
});
export type SubscriptionFilters = z.infer<typeof subscriptionFilters>;

const SUB_COLS =
  "id, user_id, store, original_transaction_id, product_id, entitlement, period_type, status, billing_period, price_usd, price_local, currency, environment, purchased_at, first_paid_at, current_period_end, will_renew, cancelled_at, cancel_reason, billing_issue_at, expired_at, refunded_at, created_at, updated_at";

export function subscriptionsQuery(f: SubscriptionFilters) {
  const embed = f.q ? "profiles!inner(email, display_name, plan)" : "profiles(email, display_name, plan)";
  let s = createAdminClient().from("subscriptions").select(`${SUB_COLS}, ${embed}`, { count: "exact" }).order("updated_at", { ascending: false });
  if (f.status) s = s.eq("status", f.status);
  if (f.store) s = s.eq("store", f.store);
  if (f.billing_period) s = s.eq("billing_period", f.billing_period);
  if (f.environment !== "all") s = s.eq("environment", f.environment);
  if (f.user_id) s = s.eq("user_id", f.user_id);
  if (f.q) {
    const t = like(f.q);
    if (t) s = s.ilike("profiles.email", `%${t}%`);
  }
  return s;
}

export const transactionFilters = z.object({
  store: z.enum(["app_store", "play_store", "stripe", "promotional", "amazon", "mac_app_store", "other"]).optional(),
  environment: z.enum(["PRODUCTION", "SANDBOX", "all"]).default("PRODUCTION"),
  kind: z.enum(["all", "payments", "refunds"]).default("all"),
  user_id: z.string().uuid().optional(),
  q: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type TransactionFilters = z.infer<typeof transactionFilters>;

const TX_COLS = "id, user_id, subscription_id, rc_event_id, store, product_id, billing_period, period_type, gross_usd, store_fee_usd, net_usd, is_refund, environment, occurred_at";

/** `window`: optional [start, end) ISO bounds (from the global date range). */
export function transactionsQuery(f: TransactionFilters, window?: { start: string; end: string } | null) {
  const embed = f.q ? "profiles!inner(email, display_name)" : "profiles(email, display_name)";
  let s = createAdminClient().from("revenue_transactions").select(`${TX_COLS}, ${embed}`, { count: "exact" }).order("occurred_at", { ascending: false });
  if (window) s = s.gte("occurred_at", window.start).lt("occurred_at", window.end);
  if (f.store) s = s.eq("store", f.store);
  if (f.environment !== "all") s = s.eq("environment", f.environment);
  if (f.kind === "refunds") s = s.eq("is_refund", true);
  if (f.kind === "payments") s = s.eq("is_refund", false);
  if (f.user_id) s = s.eq("user_id", f.user_id);
  if (f.q) {
    const t = like(f.q);
    if (t) s = s.ilike("profiles.email", `%${t}%`);
  }
  return s;
}

export const eventFilters = z.object({
  matched: z.enum(["true", "false", "all"]).default("all"),
  type: z.string().regex(/^[A-Z_]{1,60}$/).optional(),
  environment: z.enum(["PRODUCTION", "SANDBOX", "all"]).default("all"),
  errors: z.enum(["true", "false"]).optional(),
  user_id: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type EventFilters = z.infer<typeof eventFilters>;

/** Summary columns only; the raw payload stays in the database. */
const EVENT_COLS =
  "id, type, app_user_id, user_id, matched, environment, event_at, received_at, processed_at, error, product_id:payload->event->>product_id, store:payload->event->>store, price_usd:payload->event->>price, currency:payload->event->>currency, original_app_user_id:payload->event->>original_app_user_id, profiles(email)";

export function eventsQuery(f: EventFilters) {
  let s = createAdminClient().from("revenuecat_events").select(EVENT_COLS, { count: "exact" }).order("received_at", { ascending: false });
  if (f.matched !== "all") s = s.eq("matched", f.matched === "true");
  if (f.type) s = s.eq("type", f.type);
  if (f.environment !== "all") s = s.eq("environment", f.environment);
  if (f.errors === "true") s = s.not("error", "is", null);
  if (f.user_id) s = s.eq("user_id", f.user_id);
  return s;
}

/** Fetch every row of a query for CSV (1,000 per request, capped). */
export async function fetchAll<T>(build: () => { range: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: unknown }> }, cap = 50_000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < cap; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** "profiles" embeds come back as an object (or array in some typings): read the email safely. */
export function embeddedEmail(row: { profiles?: unknown }): string | null {
  const p = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
  return p && typeof p === "object" && "email" in p ? String((p as { email: unknown }).email ?? "") || null : null;
}
