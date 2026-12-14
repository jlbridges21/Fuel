/**
 * RevenueCat webhook payloads (api_version 1.0) and the rows we derive from
 * them. Only the fields we use are typed; everything else is kept verbatim in
 * public.revenuecat_events.payload.
 * https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields
 */

export type RcEventType =
  | "TEST"
  | "INITIAL_PURCHASE"
  | "RENEWAL"
  | "CANCELLATION"
  | "UNCANCELLATION"
  | "NON_RENEWING_PURCHASE"
  | "SUBSCRIPTION_PAUSED"
  | "EXPIRATION"
  | "BILLING_ISSUE"
  | "PRODUCT_CHANGE"
  | "TRANSFER"
  | "SUBSCRIPTION_EXTENDED"
  | "TEMPORARY_ENTITLEMENT_GRANT"
  | "REFUND"
  | "REFUND_REVERSED"
  | (string & {});

export interface RcEvent {
  id: string;
  type: RcEventType;
  app_user_id?: string | null;
  original_app_user_id?: string | null;
  aliases?: string[] | null;
  event_timestamp_ms?: number | null;
  product_id?: string | null;
  new_product_id?: string | null;
  entitlement_id?: string | null;
  entitlement_ids?: string[] | null;
  period_type?: "NORMAL" | "TRIAL" | "INTRO" | "PREPAID" | "PROMOTIONAL" | (string & {}) | null;
  purchased_at_ms?: number | null;
  expiration_at_ms?: number | null;
  grace_period_expiration_at_ms?: number | null;
  auto_resume_at_ms?: number | null;
  environment?: "SANDBOX" | "PRODUCTION" | (string & {}) | null;
  store?: string | null;
  transaction_id?: string | null;
  original_transaction_id?: string | null;
  /** USD price RevenueCat converted for us (negative for refunds). */
  price?: number | null;
  /** Local price + ISO currency the customer paid in. */
  price_in_purchased_currency?: number | null;
  currency?: string | null;
  /** Developer proceeds as a fraction (0.7 / 0.85) when RevenueCat knows it. */
  takehome_percentage?: number | null;
  is_trial_conversion?: boolean | null;
  renewal_number?: number | null;
  cancel_reason?: string | null;
  expiration_reason?: string | null;
  transferred_from?: string[] | null;
  transferred_to?: string[] | null;
  country_code?: string | null;
  [key: string]: unknown;
}

export interface RcWebhookBody {
  api_version?: string;
  event: RcEvent;
}

export type SubscriptionStore = "app_store" | "play_store" | "stripe" | "promotional" | "amazon" | "mac_app_store" | "other";
export type SubscriptionStatus = "trialing" | "active" | "in_grace" | "billing_issue" | "cancelled_pending" | "expired" | "refunded" | "paused";
export type BillingPeriod = "monthly" | "annual" | "weekly" | "lifetime" | "other";
export type PeriodType = "normal" | "trial" | "intro" | "prepaid";
export type Environment = "PRODUCTION" | "SANDBOX";

/** Store commission fractions (getOpsSettings().storeFees). */
export interface StoreFees {
  app_store: number;
  play_store: number;
  stripe: number;
  other: number;
}

/**
 * Columns to upsert into public.subscriptions (conflict on store +
 * original_transaction_id). Omitted keys keep their stored value.
 */
export interface SubscriptionPatch {
  store: SubscriptionStore;
  original_transaction_id: string;
  product_id: string;
  status: SubscriptionStatus;
  environment: Environment;
  entitlement?: string | null;
  period_type?: PeriodType;
  billing_period?: BillingPeriod | null;
  price_usd?: number | null;
  price_local?: number | null;
  currency?: string | null;
  purchased_at?: string | null;
  first_paid_at?: string | null;
  current_period_end?: string | null;
  will_renew?: boolean;
  cancelled_at?: string | null;
  cancel_reason?: string | null;
  billing_issue_at?: string | null;
  expired_at?: string | null;
  refunded_at?: string | null;
}

/** A row for public.revenue_transactions (user/subscription ids are added by the applier). */
export interface TransactionInsert {
  rc_event_id: string;
  store: SubscriptionStore;
  product_id: string | null;
  billing_period: BillingPeriod | null;
  period_type: PeriodType;
  gross_usd: number;
  store_fee_usd: number;
  net_usd: number;
  is_refund: boolean;
  environment: Environment;
  occurred_at: string;
}

export type BillingEventName =
  | "subscription_started"
  | "trial_converted"
  | "subscription_renewed"
  | "subscription_cancelled"
  | "subscription_uncancelled"
  | "billing_issue"
  | "subscription_expired"
  | "subscription_product_changed"
  | "refunded";

export interface BillingEventToTrack {
  name: BillingEventName;
  props: Record<string, string | number | boolean | null>;
  dedupeKey: string;
  occurredAt: string;
}

/** What the applier should do for one RevenueCat event. Pure output of mapRevenueCatEvent. */
export interface MappedEvent {
  /** "store_only": keep the raw event, change nothing (TEST, unknown types). */
  action: "apply" | "store_only";
  type: string;
  environment: Environment;
  subscription: SubscriptionPatch | null;
  transaction: TransactionInsert | null;
  /**
   * Desired profiles.plan. "trial" = access ended (expiry/refund); the applier
   * keeps another active subscription's plan and never touches a 'comp' profile.
   */
  planChange: { to: "monthly" | "annual" | "trial" } | null;
  events: BillingEventToTrack[];
  /** TRANSFER: move subscriptions from these app user ids to these. */
  transfer?: { from: string[]; to: string[] };
  notes: string[];
}

/** Facts about the user before this event (loaded by the applier). Optional in tests. */
export interface MapContext {
  /** profiles.plan before the event. */
  currentPlan?: string | null;
  /** The user already has a paid (non-refund, PRODUCTION or same-env) transaction. */
  hasPriorPaid?: boolean;
  /** period_type of the stored subscription row (for trial conversion detection). */
  previousPeriodType?: PeriodType | null;
  /** Latest positive price for this subscription (used when a refund arrives without a price). */
  lastPriceUsd?: number | null;
}
