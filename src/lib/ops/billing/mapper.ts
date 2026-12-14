/**
 * Pure RevenueCat event → database changes mapping. No I/O: the applier
 * (apply.ts) loads context, calls this, and writes the result.
 */
import type {
  BillingEventName,
  BillingEventToTrack,
  BillingPeriod,
  Environment,
  MapContext,
  MappedEvent,
  PeriodType,
  RcEvent,
  StoreFees,
  SubscriptionPatch,
  SubscriptionStatus,
  SubscriptionStore,
  TransactionInsert,
} from "./types";

const DAY = 86_400_000;

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every app user id the event mentions that could be one of our profiles (Purchases.logIn(supabaseUserId)), in priority order. */
export function candidateUserIds(e: RcEvent): string[] {
  const raw: unknown[] =
    e.type === "TRANSFER"
      ? [...(e.transferred_to ?? []), e.app_user_id]
      : [e.app_user_id, e.original_app_user_id, ...(Array.isArray(e.aliases) ? e.aliases : [])];
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v === "string" && UUID_RE.test(v) && !out.includes(v.toLowerCase())) out.push(v.toLowerCase());
  }
  return out;
}

export function mapStore(store: string | null | undefined): SubscriptionStore {
  switch ((store ?? "").toUpperCase()) {
    case "APP_STORE":
      return "app_store";
    case "MAC_APP_STORE":
      return "mac_app_store";
    case "PLAY_STORE":
      return "play_store";
    case "STRIPE":
    case "RC_BILLING":
      return "stripe";
    case "PROMOTIONAL":
      return "promotional";
    case "AMAZON":
      return "amazon";
    default:
      return "other";
  }
}

export function mapEnvironment(env: string | null | undefined): Environment {
  return (env ?? "").toUpperCase() === "SANDBOX" ? "SANDBOX" : "PRODUCTION";
}

export function mapPeriodType(p: string | null | undefined): PeriodType {
  switch ((p ?? "").toUpperCase()) {
    case "TRIAL":
      return "trial";
    case "INTRO":
      return "intro";
    case "PREPAID":
      return "prepaid";
    default:
      return "normal";
  }
}

/**
 * Billing period from the product id ("pe_annual", "monthly_499", "com.x.yearly"),
 * falling back to the purchase → expiration span RevenueCat sends.
 */
export function billingPeriodOf(productId: string | null | undefined, purchasedAtMs?: number | null, expirationAtMs?: number | null, nonRenewing = false): BillingPeriod | null {
  const id = (productId ?? "").toLowerCase();
  if (/annual|year|yearly|12[_-]?month|\b1y\b|p1y/.test(id)) return "annual";
  if (/lifetime/.test(id)) return "lifetime";
  if (/week|p1w/.test(id)) return "weekly";
  if (/month|p1m/.test(id)) return "monthly";
  if (purchasedAtMs && expirationAtMs && expirationAtMs > purchasedAtMs) {
    const days = (expirationAtMs - purchasedAtMs) / DAY;
    if (days >= 300) return "annual";
    if (days >= 25 && days <= 35) return "monthly";
    if (days >= 6 && days <= 8) return "weekly";
    return "other";
  }
  if (nonRenewing && !expirationAtMs) return "lifetime";
  return null;
}

/** Paid plan for a billing period: anything a year or longer counts as annual. */
export function planForPeriod(period: BillingPeriod | null | undefined): "monthly" | "annual" {
  return period === "monthly" || period === "weekly" ? "monthly" : "annual";
}

export function feeRateFor(store: SubscriptionStore, fees: StoreFees, takehome?: number | null): number {
  if (typeof takehome === "number" && Number.isFinite(takehome) && takehome > 0 && takehome <= 1) return round(1 - takehome, 6);
  if (store === "app_store" || store === "mac_app_store") return fees.app_store;
  if (store === "play_store") return fees.play_store;
  if (store === "stripe") return fees.stripe;
  return fees.other;
}

export function round(n: number, dp = 4): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

/** gross / fee / net for a USD amount (negative for refunds: the store returns its fee too). */
export function splitAmount(grossUsd: number, feeRate: number): { gross_usd: number; store_fee_usd: number; net_usd: number } {
  const gross = round(grossUsd);
  const fee = round(gross * feeRate);
  return { gross_usd: gross, store_fee_usd: fee, net_usd: round(gross - fee) };
}

const iso = (ms: number | null | undefined): string | null => (typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null);

function isRefund(e: RcEvent): boolean {
  if (e.type === "REFUND") return true;
  if (e.type !== "CANCELLATION") return false;
  return (e.cancel_reason ?? "").toUpperCase() === "CUSTOMER_SUPPORT" || (typeof e.price === "number" && e.price < 0);
}

const STORE_ONLY = new Set(["TEST", "REFUND_REVERSED", "INVOICE_ISSUANCE", "VIRTUAL_CURRENCY_TRANSACTION", "EXPERIMENT_ENROLLMENT"]);
const HANDLED = new Set([
  "INITIAL_PURCHASE",
  "RENEWAL",
  "CANCELLATION",
  "UNCANCELLATION",
  "NON_RENEWING_PURCHASE",
  "SUBSCRIPTION_PAUSED",
  "EXPIRATION",
  "BILLING_ISSUE",
  "PRODUCT_CHANGE",
  "TRANSFER",
  "SUBSCRIPTION_EXTENDED",
  "TEMPORARY_ENTITLEMENT_GRANT",
  "REFUND",
]);

/**
 * Map one RevenueCat event to the subscription upsert, revenue transaction,
 * plan change and product events it implies.
 */
export function mapRevenueCatEvent(e: RcEvent, storeFees: StoreFees, ctx: MapContext = {}): MappedEvent {
  const type = String(e.type ?? "").toUpperCase();
  const environment = mapEnvironment(e.environment);
  const base: MappedEvent = { action: "store_only", type, environment, subscription: null, transaction: null, planChange: null, events: [], notes: [] };
  if (STORE_ONLY.has(type) || !HANDLED.has(type)) {
    if (!STORE_ONLY.has(type)) base.notes.push(`Unhandled event type ${type}; stored only.`);
    return base;
  }

  const out: MappedEvent = { ...base, action: "apply" };
  const occurredAt = iso(e.event_timestamp_ms) ?? iso(e.purchased_at_ms) ?? new Date(0).toISOString();
  const store = mapStore(e.store);
  const periodType = mapPeriodType(e.period_type);
  const productId = (e.product_id ?? "").slice(0, 200) || "unknown";
  const billingPeriod = billingPeriodOf(e.product_id, e.purchased_at_ms, e.expiration_at_ms, type === "NON_RENEWING_PURCHASE");
  const otid = (e.original_transaction_id ?? e.transaction_id ?? (e.app_user_id ? `${e.app_user_id}:${productId}` : null))?.slice(0, 200) ?? null;
  const priceUsd = typeof e.price === "number" && Number.isFinite(e.price) ? e.price : null;
  const feeRate = feeRateFor(store, storeFees, e.takehome_percentage);
  const entitlement = e.entitlement_id ?? e.entitlement_ids?.[0] ?? null;
  const sandbox = environment === "SANDBOX";

  const track = (name: BillingEventName, extra: Record<string, string | number | boolean | null> = {}) => {
    // Sandbox purchases update the plan (so test builds work) but never feed
    // product analytics or automations.
    if (sandbox) return;
    const ev: BillingEventToTrack = {
      name,
      props: { product_id: productId, store, billing_period: billingPeriod, period_type: periodType, ...extra },
      dedupeKey: `rc:${e.id}:${name}`,
      occurredAt,
    };
    out.events.push(ev);
  };

  const sub = (status: SubscriptionStatus, extra: Partial<SubscriptionPatch> = {}): SubscriptionPatch | null => {
    if (!otid) {
      out.notes.push("No transaction id; subscription row not updated.");
      return null;
    }
    return { store, original_transaction_id: otid, product_id: productId, status, environment, ...extra };
  };

  const paidTx = (isRefundTx = false, amountOverride?: number): TransactionInsert | null => {
    const amount = amountOverride ?? priceUsd;
    if (amount === null || amount === 0) return null;
    const signed = isRefundTx ? -Math.abs(amount) : Math.abs(amount);
    return {
      rc_event_id: e.id,
      store,
      product_id: productId,
      billing_period: billingPeriod,
      period_type: periodType,
      ...splitAmount(signed, feeRate),
      is_refund: isRefundTx,
      environment,
      occurred_at: occurredAt,
    };
  };

  const priceFields = (): Partial<SubscriptionPatch> =>
    priceUsd !== null && priceUsd > 0
      ? { price_usd: round(priceUsd), price_local: typeof e.price_in_purchased_currency === "number" ? round(Math.abs(e.price_in_purchased_currency)) : null, currency: e.currency ? String(e.currency).slice(0, 10).toUpperCase() : null }
      : {};

  const entitled = { planChange: { to: planForPeriod(billingPeriod) } as const };

  switch (type) {
    case "INITIAL_PURCHASE": {
      const paid = periodType !== "trial" && (priceUsd ?? 0) > 0;
      out.subscription = sub(periodType === "trial" ? "trialing" : "active", {
        entitlement,
        period_type: periodType,
        billing_period: billingPeriod,
        ...priceFields(),
        purchased_at: iso(e.purchased_at_ms),
        current_period_end: iso(e.expiration_at_ms),
        will_renew: true,
        cancelled_at: null,
        cancel_reason: null,
        billing_issue_at: null,
        expired_at: null,
        refunded_at: null,
        ...(paid ? { first_paid_at: iso(e.purchased_at_ms) ?? occurredAt } : {}),
      });
      out.transaction = periodType === "trial" ? null : paidTx();
      out.planChange = entitled.planChange;
      if (periodType !== "trial") {
        track("subscription_started", { price_usd: priceUsd });
        if (ctx.currentPlan === "trial" && !ctx.hasPriorPaid) track("trial_converted", { price_usd: priceUsd, via: "first_purchase" });
      }
      break;
    }
    case "RENEWAL": {
      const conversion = e.is_trial_conversion === true || ctx.previousPeriodType === "trial" || ctx.previousPeriodType === "intro";
      out.subscription = sub("active", {
        entitlement,
        period_type: periodType,
        billing_period: billingPeriod,
        ...priceFields(),
        current_period_end: iso(e.expiration_at_ms),
        will_renew: true,
        billing_issue_at: null,
        expired_at: null,
        ...(conversion || !ctx.hasPriorPaid ? { first_paid_at: iso(e.purchased_at_ms) ?? occurredAt } : {}),
      });
      out.transaction = paidTx();
      out.planChange = entitled.planChange;
      track("subscription_renewed", { price_usd: priceUsd, renewal_number: typeof e.renewal_number === "number" ? e.renewal_number : null });
      if (conversion) {
        track("trial_converted", { price_usd: priceUsd, via: "store_trial" });
        track("subscription_started", { price_usd: priceUsd });
      }
      break;
    }
    case "NON_RENEWING_PURCHASE": {
      out.subscription = sub("active", {
        entitlement,
        period_type: periodType,
        billing_period: billingPeriod,
        ...priceFields(),
        purchased_at: iso(e.purchased_at_ms),
        first_paid_at: iso(e.purchased_at_ms) ?? occurredAt,
        current_period_end: iso(e.expiration_at_ms),
        will_renew: false,
      });
      out.transaction = paidTx();
      out.planChange = entitled.planChange;
      track("subscription_started", { price_usd: priceUsd, non_renewing: true });
      if (ctx.currentPlan === "trial" && !ctx.hasPriorPaid) track("trial_converted", { price_usd: priceUsd, via: "first_purchase" });
      break;
    }
    case "CANCELLATION":
    case "REFUND": {
      if (isRefund(e)) {
        const amount = priceUsd !== null && priceUsd !== 0 ? priceUsd : (ctx.lastPriceUsd ?? null);
        out.subscription = sub("refunded", { refunded_at: occurredAt, will_renew: false, cancelled_at: occurredAt, cancel_reason: e.cancel_reason ?? "CUSTOMER_SUPPORT" });
        out.transaction = amount !== null ? paidTx(true, amount) : null;
        if (amount === null) out.notes.push("Refund without a price; no refund transaction recorded.");
        out.planChange = { to: "trial" };
        track("refunded", { amount_usd: amount !== null ? round(Math.abs(amount)) : null, reason: e.cancel_reason ?? null });
      } else {
        const end = iso(e.expiration_at_ms);
        out.subscription = sub("cancelled_pending", { will_renew: false, cancelled_at: occurredAt, cancel_reason: e.cancel_reason ?? null, ...(end ? { current_period_end: end } : {}) });
        track("subscription_cancelled", { reason: e.cancel_reason ?? null });
      }
      break;
    }
    case "UNCANCELLATION": {
      out.subscription = sub("active", { will_renew: true, cancelled_at: null, cancel_reason: null });
      out.planChange = entitled.planChange;
      track("subscription_uncancelled");
      break;
    }
    case "EXPIRATION": {
      out.subscription = sub("expired", { will_renew: false, expired_at: iso(e.expiration_at_ms) ?? occurredAt });
      out.planChange = { to: "trial" };
      track("subscription_expired", { reason: e.expiration_reason ?? null });
      break;
    }
    case "BILLING_ISSUE": {
      const grace = e.grace_period_expiration_at_ms ?? null;
      const eventMs = e.event_timestamp_ms ?? Date.parse(occurredAt);
      const inGrace = typeof grace === "number" && grace > eventMs;
      out.subscription = sub(inGrace ? "in_grace" : "billing_issue", { billing_issue_at: occurredAt, ...(inGrace ? { current_period_end: iso(grace) } : {}) });
      track("billing_issue", { in_grace: inGrace, grace_until: iso(grace) });
      break;
    }
    case "PRODUCT_CHANGE": {
      // Informational: the new product's charge arrives as its own RENEWAL/INITIAL_PURCHASE.
      track("subscription_product_changed", { from_product: productId, to_product: (e.new_product_id ?? "").slice(0, 200) || null });
      break;
    }
    case "SUBSCRIPTION_PAUSED": {
      out.subscription = sub("paused", { will_renew: false });
      break;
    }
    case "SUBSCRIPTION_EXTENDED": {
      out.subscription = sub("active", { current_period_end: iso(e.expiration_at_ms) });
      out.planChange = entitled.planChange;
      break;
    }
    case "TEMPORARY_ENTITLEMENT_GRANT": {
      out.planChange = entitled.planChange;
      out.notes.push("Temporary entitlement granted during a store outage.");
      break;
    }
    case "TRANSFER": {
      out.transfer = { from: (e.transferred_from ?? []).filter((x): x is string => typeof x === "string"), to: (e.transferred_to ?? []).filter((x): x is string => typeof x === "string") };
      break;
    }
  }
  return out;
}
