/**
 * Admin alert evaluators: pure functions over already-fetched inputs, plus the
 * per-person 24-hour cooldown bookkeeping kept in
 * admin_notification_settings.last_alerts ({ <alert key>: ISO, new_paid_cursor: ISO }).
 */
import { fmtNum, fmtUsd } from "../format";
import type { AlertKey } from "../notify-config";

export const ALERT_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const NEW_PAID_CURSOR = "new_paid_cursor";

export type LastAlerts = Record<string, string | undefined>;

export interface AlertMessage {
  key: AlertKey;
  title: string;
  body: string;
  /** Host-relative admin path, e.g. "/revenue". */
  path: string;
  /** Extra lines for the email version. */
  lines: string[];
}

/** True while the alert is inside its 24 h cooldown for this person. */
export function isCoolingDown(last: LastAlerts | null | undefined, key: AlertKey, now: Date, cooldownMs = ALERT_COOLDOWN_MS): boolean {
  const iso = last?.[key];
  if (!iso) return false;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return false;
  return now.getTime() - t < cooldownMs;
}

/** last_alerts after sending `key` at `now` (immutable). */
export function markAlertSent(last: LastAlerts | null | undefined, key: AlertKey, now: Date): LastAlerts {
  return { ...(last ?? {}), [key]: now.toISOString() };
}

// ---------------------------------------------------------------- evaluators

/** Everyone's AI spend this month passed the warning level. Information only: nobody's AI is paused by it. */
export function evaluateAiBudget(input: { monthToDateUsd: number; alertUsd: number }): AlertMessage | null {
  const { monthToDateUsd: spent, alertUsd } = input;
  if (!(alertUsd > 0) || spent < alertUsd) return null;
  return {
    key: "ai_budget",
    title: `AI spend this month has reached ${fmtUsd(spent, { cents: true })}`,
    body: `That's past the ${fmtUsd(alertUsd)} alert level. Nothing is paused: each person has their own monthly limit.`,
    path: "/unit-economics",
    lines: [`Month-to-date AI spend: ${fmtUsd(spent, { cents: true })}`, `Alert level: ${fmtUsd(alertUsd)}`, "Each person's own monthly limit still applies."],
  };
}

export function evaluateErrorSpike(input: { errorsLastHour: number; threshold: number; topCategories?: Array<{ category: string; count: number }> }): AlertMessage | null {
  if (!(input.threshold > 0) || input.errorsLastHour < input.threshold) return null;
  const cats = (input.topCategories ?? []).filter((c) => c.count > 0);
  return {
    key: "error_spike",
    title: `${fmtNum(input.errorsLastHour)} app errors in the last hour`,
    body: `Threshold is ${fmtNum(input.threshold)} per hour.${cats.length ? ` Mostly: ${cats.map((c) => `${c.category} (${c.count})`).join(", ")}.` : ""}`,
    path: "/settings/integrations",
    lines: [`Errors in the last hour: ${fmtNum(input.errorsLastHour)}`, `Threshold: ${fmtNum(input.threshold)} per hour`, ...cats.map((c) => `${c.category}: ${fmtNum(c.count)}`)],
  };
}

export function evaluateRefundSpike(input: { refundsLast24h: number; refundedUsd: number; threshold: number }): AlertMessage | null {
  if (!(input.threshold > 0) || input.refundsLast24h < input.threshold) return null;
  return {
    key: "refund_spike",
    title: `${fmtNum(input.refundsLast24h)} refunds in the last 24 hours`,
    body: `${fmtUsd(Math.abs(input.refundedUsd), { cents: true })} refunded (threshold ${fmtNum(input.threshold)} per day).`,
    path: "/billing",
    lines: [`Refunds in the last 24 h: ${fmtNum(input.refundsLast24h)}`, `Amount: ${fmtUsd(Math.abs(input.refundedUsd), { cents: true })}`, `Threshold: ${fmtNum(input.threshold)} per day`],
  };
}

export interface WebhookRunState {
  last_error?: string | null;
  last_error_at?: string | null;
}

export function evaluateWebhookFailures(input: {
  revenuecatEventErrors24h: number;
  revenuecatRun?: WebhookRunState | null;
  resendRun?: WebhookRunState | null;
  now: Date;
}): AlertMessage | null {
  const since = input.now.getTime() - ALERT_COOLDOWN_MS;
  const recent = (s?: WebhookRunState | null) => Boolean(s?.last_error && s.last_error_at && new Date(s.last_error_at).getTime() >= since);
  const lines: string[] = [];
  if (input.revenuecatEventErrors24h > 0) lines.push(`RevenueCat: ${fmtNum(input.revenuecatEventErrors24h)} event${input.revenuecatEventErrors24h === 1 ? "" : "s"} failed to process in the last 24 h.`);
  if (recent(input.revenuecatRun)) lines.push(`RevenueCat webhook last error: ${String(input.revenuecatRun!.last_error).slice(0, 160)}`);
  if (recent(input.resendRun)) lines.push(`Resend webhook last error: ${String(input.resendRun!.last_error).slice(0, 160)}`);
  if (!lines.length) return null;
  const which = [input.revenuecatEventErrors24h > 0 || recent(input.revenuecatRun) ? "RevenueCat" : null, recent(input.resendRun) ? "Resend" : null].filter(Boolean).join(" and ");
  return {
    key: "webhook_failures",
    title: `${which} webhook failures`,
    body: lines[0],
    path: input.revenuecatEventErrors24h > 0 ? "/billing" : "/settings/integrations",
    lines,
  };
}

export interface NewPaidEvent {
  userId: string | null;
  email: string | null;
  occurredAt: string;
  priceUsd: number | null;
}

/** One alert listing every subscription_started after the cursor. */
export function evaluateNewPaid(input: { events: NewPaidEvent[]; cursor: string | null }): AlertMessage | null {
  const after = input.cursor ? new Date(input.cursor).getTime() : -Infinity;
  const t = (s: string) => new Date(s).getTime();
  const events = input.events.filter((e) => t(e.occurredAt) > after).sort((a, b) => t(a.occurredAt) - t(b.occurredAt));
  if (!events.length) return null;
  const n = events.length;
  const describe = (e: NewPaidEvent) => `${e.email ?? "Unknown user"}${e.priceUsd !== null && e.priceUsd > 0 ? ` (${fmtUsd(e.priceUsd, { cents: true })})` : ""}`;
  return {
    key: "new_paid",
    title: n === 1 ? "New paying subscriber" : `${n} new paying subscribers`,
    body: n === 1 ? describe(events[0]) : `${events.slice(0, 3).map(describe).join(", ")}${n > 3 ? ` and ${n - 3} more` : ""}`,
    path: n === 1 && events[0].userId ? `/users/${events[0].userId}` : "/revenue",
    lines: events.slice(0, 50).map((e) => `${describe(e)} — ${new Date(e.occurredAt).toISOString().replace("T", " ").slice(0, 16)} UTC`).concat(n > 50 ? [`…and ${n - 50} more`] : []),
  };
}

/** Where a person's new-paid check starts: their stored cursor, else 24 h ago. */
export function newPaidCursor(last: LastAlerts | null | undefined, now: Date): string {
  const c = last?.[NEW_PAID_CURSOR];
  if (c && !Number.isNaN(new Date(c).getTime())) return c;
  return new Date(now.getTime() - ALERT_COOLDOWN_MS).toISOString();
}

/** Latest occurredAt among events (the next cursor), or the given fallback. */
export function latestEventAt(events: NewPaidEvent[], fallback: string): string {
  const t = (s: string) => new Date(s).getTime();
  const latest = events.reduce((m, e) => (t(e.occurredAt) > t(m) ? e.occurredAt : m), fallback);
  return new Date(latest).toISOString();
}
