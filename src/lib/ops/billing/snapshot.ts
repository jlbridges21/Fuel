/**
 * Pure mapping of a RevenueCat REST v1 subscriber record
 * (GET /v1/subscribers/{app_user_id}) to subscription rows and a plan.
 * Used by "Sync now". It never creates revenue: prices here are in the
 * customer's currency and are only stored as price_usd when that is USD.
 */
import { billingPeriodOf, mapEnvironment, mapStore, planForPeriod, round } from "./mapper";
import type { PeriodType, SubscriptionPatch, SubscriptionStatus } from "./types";

interface V1Subscription {
  expires_date?: string | null;
  purchase_date?: string | null;
  original_purchase_date?: string | null;
  period_type?: string | null;
  store?: string | null;
  is_sandbox?: boolean | null;
  unsubscribe_detected_at?: string | null;
  billing_issues_detected_at?: string | null;
  grace_period_expires_date?: string | null;
  refunded_at?: string | null;
  store_transaction_id?: string | null;
  price?: { amount?: number | null; currency?: string | null } | null;
}

interface V1Entitlement {
  expires_date?: string | null;
  purchase_date?: string | null;
  product_identifier?: string | null;
}

export interface V1SubscriberResponse {
  subscriber?: {
    original_app_user_id?: string | null;
    entitlements?: Record<string, V1Entitlement> | null;
    subscriptions?: Record<string, V1Subscription> | null;
  } | null;
}

export interface SnapshotRow {
  /** Synthetic id used only when no stored row matches (user, store, product). */
  fallbackOriginalTransactionId: string;
  patch: Omit<SubscriptionPatch, "original_transaction_id">;
}

export interface SubscriberSnapshot {
  rows: SnapshotRow[];
  /** Plan implied by active entitlements ("trial" when none are active). */
  plan: "monthly" | "annual" | "trial";
  activeEntitlements: string[];
}

const ms = (s: string | null | undefined): number | null => {
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
};
const iso = (s: string | null | undefined): string | null => {
  const t = ms(s);
  return t === null ? null : new Date(t).toISOString();
};

function periodTypeOf(p: string | null | undefined): PeriodType {
  const v = (p ?? "").toLowerCase();
  return v === "trial" ? "trial" : v === "intro" ? "intro" : v === "prepaid" ? "prepaid" : "normal";
}

export function mapSubscriberSnapshot(json: V1SubscriberResponse, now = new Date()): SubscriberSnapshot {
  const nowMs = now.getTime();
  const subs = json.subscriber?.subscriptions ?? {};
  const rows: SnapshotRow[] = [];
  for (const [productId, s] of Object.entries(subs)) {
    if (!s || typeof s !== "object") continue;
    const exp = ms(s.expires_date);
    const grace = ms(s.grace_period_expires_date);
    const periodType = periodTypeOf(s.period_type);
    let status: SubscriptionStatus;
    if (s.refunded_at) status = "refunded";
    else if (exp !== null && exp <= nowMs && !(grace !== null && grace > nowMs)) status = "expired";
    else if (s.billing_issues_detected_at) status = grace !== null && grace > nowMs ? "in_grace" : "billing_issue";
    else if (s.unsubscribe_detected_at) status = "cancelled_pending";
    else if (periodType === "trial") status = "trialing";
    else status = "active";
    const usd = s.price && (s.price.currency ?? "").toUpperCase() === "USD" && typeof s.price.amount === "number" ? round(s.price.amount) : undefined;
    const purchased = iso(s.original_purchase_date) ?? iso(s.purchase_date);
    rows.push({
      fallbackOriginalTransactionId: `rc-sync:${productId}:${purchased ?? "unknown"}`.slice(0, 200),
      patch: {
        store: mapStore(s.store),
        product_id: productId.slice(0, 200),
        status,
        environment: mapEnvironment(s.is_sandbox ? "SANDBOX" : "PRODUCTION"),
        period_type: periodType,
        billing_period: billingPeriodOf(productId, ms(s.purchase_date), exp),
        ...(usd !== undefined ? { price_usd: usd, currency: "USD" } : {}),
        purchased_at: purchased,
        current_period_end: status === "in_grace" ? iso(s.grace_period_expires_date) : iso(s.expires_date),
        will_renew: !s.unsubscribe_detected_at && !s.refunded_at && status !== "expired",
        cancelled_at: iso(s.unsubscribe_detected_at),
        billing_issue_at: iso(s.billing_issues_detected_at),
        expired_at: status === "expired" ? iso(s.expires_date) : null,
        refunded_at: iso(s.refunded_at),
      },
    });
  }

  const active: string[] = [];
  let plan: SubscriberSnapshot["plan"] = "trial";
  for (const [id, ent] of Object.entries(json.subscriber?.entitlements ?? {})) {
    const exp = ms(ent?.expires_date);
    if (exp !== null && exp <= nowMs) continue;
    active.push(id);
    const p = planForPeriod(billingPeriodOf(ent?.product_identifier, ms(ent?.purchase_date), exp, exp === null));
    if (p === "annual" || plan === "trial") plan = p;
  }
  return { rows, plan, activeEntitlements: active };
}
