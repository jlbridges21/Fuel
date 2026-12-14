/**
 * Client-safe copy of the event catalog's names, labels and groups (src/lib/events.ts
 * is server-only). Kept in sync by tests/unit/ops-customers.test.ts — when you add
 * an event there, add it here too.
 */
export interface EventNameInfo {
  name: string;
  label: string;
  group: string;
}

export const EVENT_NAME_LIST: readonly EventNameInfo[] = [
  { name: "signed_up", label: "Signed up", group: "Lifecycle" },
  { name: "onboarding_completed", label: "Finished onboarding", group: "Lifecycle" },
  { name: "app_opened", label: "Opened the app", group: "Engagement" },
  { name: "scan_completed", label: "Completed a scan", group: "Engagement" },
  { name: "meal_logged", label: "Logged a meal", group: "Engagement" },
  { name: "push_enabled", label: "Turned on push", group: "Engagement" },
  { name: "push_disabled", label: "Turned off push", group: "Engagement" },
  { name: "trial_limit_warning", label: "Trial: 10 scans left", group: "Trial" },
  { name: "trial_limit_reached", label: "Trial: used all scans", group: "Trial" },
  { name: "paywall_viewed", label: "Saw the paywall", group: "Trial" },
  { name: "install", label: "Installed the app", group: "Lifecycle" },
  { name: "subscription_started", label: "Subscription started", group: "Billing" },
  { name: "trial_converted", label: "Converted to paid", group: "Billing" },
  { name: "subscription_renewed", label: "Subscription renewed", group: "Billing" },
  { name: "subscription_cancelled", label: "Subscription cancelled", group: "Billing" },
  { name: "subscription_uncancelled", label: "Cancellation undone", group: "Billing" },
  { name: "billing_issue", label: "Billing issue", group: "Billing" },
  { name: "subscription_expired", label: "Subscription expired", group: "Billing" },
  { name: "subscription_product_changed", label: "Changed plan", group: "Billing" },
  { name: "refunded", label: "Refunded", group: "Billing" },
  { name: "cancellation_reason", label: "Gave a cancellation reason", group: "Billing" },
  { name: "email_sent", label: "Email sent", group: "Messaging" },
  { name: "email_delivered", label: "Email delivered", group: "Messaging" },
  { name: "email_opened", label: "Email opened", group: "Messaging" },
  { name: "email_clicked", label: "Email clicked", group: "Messaging" },
  { name: "email_bounced", label: "Email bounced", group: "Messaging" },
  { name: "email_complained", label: "Marked as spam", group: "Messaging" },
  { name: "email_unsubscribed", label: "Unsubscribed from email", group: "Messaging" },
  { name: "email_resubscribed", label: "Resubscribed to email", group: "Messaging" },
  { name: "push_sent", label: "Push sent", group: "Messaging" },
  { name: "push_clicked", label: "Push opened", group: "Messaging" },
  { name: "admin_action", label: "Admin action", group: "Admin" },
];

export const EVENT_LABELS: Record<string, string> = Object.fromEntries(EVENT_NAME_LIST.map((e) => [e.name, e.label]));

/** Friendly label for an event name (falls back to the raw name). */
export function eventLabel(name: string): string {
  return EVENT_LABELS[name] ?? name.replace(/_/g, " ");
}
