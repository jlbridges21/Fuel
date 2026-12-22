/** Admin digest + alert options (client-safe). */
export const ALERT_KEYS = ["ai_budget", "error_spike", "refund_spike", "webhook_failures", "new_paid"] as const;
export type AlertKey = (typeof ALERT_KEYS)[number];

export const ALERT_LABEL: Record<AlertKey, { label: string; hint: string }> = {
  ai_budget: { label: "AI spend over the alert level", hint: "When everyone's AI spend this month passes the total alert level. Nothing is paused." },
  error_spike: { label: "Error spike", hint: "When app errors in the last hour pass the threshold in Settings." },
  refund_spike: { label: "Refund spike", hint: "When refunds in the last 24 hours pass the threshold." },
  webhook_failures: { label: "Webhook failures", hint: "When RevenueCat or Resend webhooks fail or stop arriving." },
  new_paid: { label: "New paying subscriber", hint: "Each new paid subscription." },
};

export type DigestFrequency = "off" | "daily" | "weekly" | "monthly";
export interface NotificationSettings {
  digest_frequency: DigestFrequency;
  digest_channel: "email" | "push" | "both";
  send_hour: number;
  weekly_day: number;
  alerts: Record<AlertKey, boolean>;
  last_digest_at?: string | null;
}
