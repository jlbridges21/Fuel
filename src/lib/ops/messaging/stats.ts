/** Shapes + pure math for the Email & push dashboard (client-safe). */
export interface Funnel {
  total: number;
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  bounced: number;
  complained: number;
  unsubscribed: number;
  failed: number;
  skipped: number;
}

export const FUNNEL_KEYS: Array<keyof Funnel> = ["total", "sent", "delivered", "opened", "clicked", "bounced", "complained", "unsubscribed", "failed", "skipped"];

export function emptyFunnel(): Funnel {
  return { total: 0, sent: 0, delivered: 0, opened: 0, clicked: 0, bounced: 0, complained: 0, unsubscribed: 0, failed: 0, skipped: 0 };
}

export function addFunnel(a: Funnel, row: Partial<Record<keyof Funnel, number | string | null>>): Funnel {
  const out = { ...a };
  for (const k of FUNNEL_KEYS) out[k] += Number(row[k] ?? 0) || 0;
  return out;
}

/** Rates use delivered (or sent when no delivery data yet) as the base. */
export function rates(f: Funnel) {
  const base = f.delivered || f.sent;
  const div = (a: number, b: number) => (b ? a / b : null);
  return {
    deliveryRate: div(f.delivered, f.sent),
    openRate: div(f.opened, base),
    clickRate: div(f.clicked, base),
    bounceRate: div(f.bounced, f.sent),
    complaintRate: div(f.complained, f.sent),
    unsubscribeRate: div(f.unsubscribed, base),
  };
}

export interface MessageRow {
  id: string;
  created_at: string;
  channel: "email" | "push";
  category: string;
  status: string;
  skip_reason: string | null;
  error: string | null;
  to_email: string | null;
  subject: string | null;
  user_id: string | null;
  flow_id: string | null;
  flow_name?: string | null;
  node_id: string | null;
  broadcast_id: string | null;
  broadcast_name?: string | null;
  template_id: string | null;
  sent_at: string | null;
  delivered_at: string | null;
  opened_at: string | null;
  clicked_at: string | null;
  bounced_at: string | null;
  unsubscribed_at: string | null;
}

export const SKIP_REASON_LABELS: Record<string, string> = {
  unsubscribed: "Unsubscribed",
  suppressed: "Suppressed (bounce/spam)",
  no_email: "No email",
  no_push_subscription: "Push not enabled",
  not_configured: "Not configured",
  capped: "Frequency cap",
  quiet_hours: "Quiet hours",
  duplicate: "Duplicate",
  disabled_account: "Account disabled",
  missing_template: "Template missing",
};
