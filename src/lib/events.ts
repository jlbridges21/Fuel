import "server-only";
import { z } from "zod";
import { scanAllowance } from "./plans";
import { createAdminClient } from "./supabase/server";

/**
 * Product event catalog. Events power the admin dashboards (funnels, retention)
 * and automation triggers. They hold counts and timestamps only — never what
 * someone ate, weighed or photographed.
 */
export const EVENT_CATALOG = {
  // Lifecycle (signed_up and onboarding_completed are written by database triggers)
  signed_up: { label: "Signed up", group: "Lifecycle", client: false },
  onboarding_completed: { label: "Finished onboarding", group: "Lifecycle", client: false },
  app_opened: { label: "Opened the app", group: "Engagement", client: true },
  scan_completed: { label: "Completed a scan", group: "Engagement", client: false },
  meal_logged: { label: "Logged a meal", group: "Engagement", client: false },
  push_enabled: { label: "Turned on push", group: "Engagement", client: false },
  push_disabled: { label: "Turned off push", group: "Engagement", client: false },
  // Trial + paywall
  trial_limit_warning: { label: "Trial: 10 scans left", group: "Trial", client: false },
  trial_limit_reached: { label: "Trial: used all scans", group: "Trial", client: false },
  paywall_viewed: { label: "Saw the paywall", group: "Trial", client: true },
  install: { label: "Installed the app", group: "Lifecycle", client: true },
  // Subscriptions (RevenueCat)
  subscription_started: { label: "Subscription started", group: "Billing", client: false },
  trial_converted: { label: "Converted to paid", group: "Billing", client: false },
  subscription_renewed: { label: "Subscription renewed", group: "Billing", client: false },
  subscription_cancelled: { label: "Subscription cancelled", group: "Billing", client: false },
  subscription_uncancelled: { label: "Cancellation undone", group: "Billing", client: false },
  billing_issue: { label: "Billing issue", group: "Billing", client: false },
  subscription_expired: { label: "Subscription expired", group: "Billing", client: false },
  subscription_product_changed: { label: "Changed plan", group: "Billing", client: false },
  refunded: { label: "Refunded", group: "Billing", client: false },
  cancellation_reason: { label: "Gave a cancellation reason", group: "Billing", client: false },
  // Messaging
  email_sent: { label: "Email sent", group: "Messaging", client: false },
  email_delivered: { label: "Email delivered", group: "Messaging", client: false },
  email_opened: { label: "Email opened", group: "Messaging", client: false },
  email_clicked: { label: "Email clicked", group: "Messaging", client: false },
  email_bounced: { label: "Email bounced", group: "Messaging", client: false },
  email_complained: { label: "Marked as spam", group: "Messaging", client: false },
  email_unsubscribed: { label: "Unsubscribed from email", group: "Messaging", client: false },
  email_resubscribed: { label: "Resubscribed to email", group: "Messaging", client: false },
  push_sent: { label: "Push sent", group: "Messaging", client: false },
  push_clicked: { label: "Push opened", group: "Messaging", client: true },
  // Admin
  admin_action: { label: "Admin action", group: "Admin", client: false },
} as const;

export type EventName = keyof typeof EVENT_CATALOG;
export const EVENT_NAMES = Object.keys(EVENT_CATALOG) as EventName[];
export const CLIENT_EVENT_NAMES = EVENT_NAMES.filter((n) => EVENT_CATALOG[n].client);
export type EventSource = "app" | "server" | "marketing" | "revenuecat" | "resend" | "admin" | "backfill";

/** Props must stay small and free of health data: flat strings, numbers and booleans only. */
export const eventPropsSchema = z
  .record(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), z.union([z.string().max(200), z.number().finite(), z.boolean(), z.null()]))
  .refine((o) => Object.keys(o).length <= 20, "Too many properties");

export interface TrackOptions {
  source?: EventSource;
  occurredAt?: Date | string;
  /** Makes the event idempotent: a second event with the same key is ignored. */
  dedupeKey?: string;
  anonymousId?: string;
}

/**
 * Record an event. Never throws: analytics must not break the product.
 * Returns true when the event was stored (false if deduplicated or failed).
 */
export async function track(userId: string | null, name: EventName, props: Record<string, string | number | boolean | null> = {}, opts: TrackOptions = {}): Promise<boolean> {
  try {
    const parsed = eventPropsSchema.safeParse(props);
    const row = {
      user_id: userId,
      name,
      props: parsed.success ? parsed.data : {},
      source: opts.source ?? "server",
      occurred_at: opts.occurredAt ? new Date(opts.occurredAt).toISOString() : new Date().toISOString(),
      dedupe_key: opts.dedupeKey ?? null,
      anonymous_id: opts.anonymousId ?? null,
    };
    const { error } = await createAdminClient().from("events").insert(row);
    if (error) {
      // 23505 = duplicate dedupe key (expected); 42P01 = migration not run yet.
      if (error.code !== "23505" && error.code !== "42P01") console.error("[events] insert failed", error.code);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** After a counted scan succeeds: scan_completed, plus trial warnings at 10 left and at the limit. */
export async function trackScanCompleted(userId: string, feature: string, requestId: string) {
  try {
    const allowance = await scanAllowance(userId);
    // For paid/comp users scanAllowance doesn't count; count directly for the scan number.
    let used = allowance.used;
    if (allowance.limit === null) {
      const { count } = await createAdminClient()
        .from("ai_usage_logs")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .in("feature", ["photo", "label", "text"])
        .in("status", ["success", "pending"]);
      used = count ?? 0;
    }
    await track(userId, "scan_completed", { feature, scan_number: used, success: true }, { dedupeKey: `scan:${requestId}` });
    if (allowance.limit !== null) {
      if (allowance.limit > 10 && used === allowance.limit - 10) {
        await track(userId, "trial_limit_warning", { scans_used: used, scans_remaining: 10, limit: allowance.limit }, { dedupeKey: `trial_warning:${userId}:${allowance.limit}` });
      }
      if (used >= allowance.limit) {
        await track(userId, "trial_limit_reached", { scans_used: used, limit: allowance.limit }, { dedupeKey: `trial_reached:${userId}:${allowance.limit}` });
      }
    }
  } catch {
    /* analytics never breaks scanning */
  }
}

/** The user saw an upgrade prompt. At most once per user per placement per day. */
export async function trackPaywallViewed(userId: string, placement: string) {
  const day = new Date().toISOString().slice(0, 10);
  await track(userId, "paywall_viewed", { placement }, { dedupeKey: `paywall:${userId}:${placement}:${day}` });
}
