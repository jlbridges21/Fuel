import "server-only";
import { opsEnv, serverEnv } from "../../env";
import { createAdminClient } from "../../supabase/server";
import { getRevenueSummary, type RevenueSummary } from "../billing/metrics";
import { sendPush, sendRawEmail, type SendResult } from "../messaging/send";
import { getKpiSummary, type KpiSummary } from "../metrics";
import { ALERT_KEYS, type AlertKey, type NotificationSettings } from "../notify-config";
import { getOpsSettings, getState } from "../state";
import {
  evaluateAiBudget,
  evaluateErrorSpike,
  evaluateNewPaid,
  evaluateRefundSpike,
  evaluateWebhookFailures,
  isCoolingDown,
  latestEventAt,
  markAlertSent,
  NEW_PAID_CURSOR,
  newPaidCursor,
  type AlertMessage,
  type LastAlerts,
  type NewPaidEvent,
  type WebhookRunState,
} from "./alerts";
import { buildDigestContent, renderAlert, renderDigest, type RenderedMessage } from "./content";
import { digestPeriod, isDigestDue, type DigestPeriod } from "./schedule";

/**
 * The hourly admin digest + alert job (GET /api/cron/admin-digests). Sends
 * through the messaging module (message_log category "admin"; suppressions
 * respected; skipped with a reason when Resend / web push isn't configured).
 */

export interface DigestRunCounts {
  people: number;
  createdSettings: number;
  digestsDue: number;
  digestsSent: number;
  digestsSkipped: number;
  digestsFailed: number;
  alertsTriggered: number;
  alertsSent: number;
  alertsSkipped: number;
  alertsFailed: number;
  deadlineHit: boolean;
}

export const emptyDigestCounts = (): DigestRunCounts => ({
  people: 0,
  createdSettings: 0,
  digestsDue: 0,
  digestsSent: 0,
  digestsSkipped: 0,
  digestsFailed: 0,
  alertsTriggered: 0,
  alertsSent: 0,
  alertsSkipped: 0,
  alertsFailed: 0,
  deadlineHit: false,
});

interface Person {
  id: string;
  email: string;
  display_name: string | null;
  timezone: string | null;
}

interface SettingsRow extends NotificationSettings {
  user_id: string;
  last_alerts: LastAlerts | null;
}

type Outcome = "sent" | "skipped" | "failed";

/** Combined outcome of the per-channel sends: sent if any channel sent, failed if any failed (and none sent). */
function combine(results: SendResult[]): Outcome {
  if (results.some((r) => r.status === "sent")) return "sent";
  if (results.some((r) => r.status === "failed")) return "failed";
  return "skipped";
}

async function deliver(person: Person, channel: NotificationSettings["digest_channel"], msg: RenderedMessage, keyBase: string): Promise<Outcome> {
  const results: SendResult[] = [];
  if (channel === "email" || channel === "both") {
    results.push(await sendRawEmail({ to: person.email, subject: msg.subject, html: msg.html, text: msg.text, userId: person.id, category: "admin", idempotencyKey: `${keyBase}:email` }));
  }
  if (channel === "push" || channel === "both") {
    results.push(await sendPush({ userId: person.id, title: msg.push.title, body: msg.push.body, url: msg.push.url, category: "admin", idempotencyKey: `${keyBase}:push` }));
  }
  return combine(results);
}

/** Shared alert signals, fetched at most once per run and only when someone needs them. */
function signalLoader(now: Date) {
  const admin = createAdminClient();
  const hourAgo = new Date(now.getTime() - 3_600_000).toISOString();
  const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
  const memo = new Map<string, Promise<unknown>>();
  const once = <T>(k: string, f: () => Promise<T>): Promise<T> => {
    if (!memo.has(k)) memo.set(k, f());
    return memo.get(k) as Promise<T>;
  };
  return {
    settings: () => once("settings", () => getOpsSettings()),
    aiBudget: () =>
      once("ai", async () => {
        const { data, error } = await admin.rpc("ops_kpis_now", {});
        if (error) throw new Error(`ops_kpis_now: ${error.message}`);
        const r = (data ?? {}) as { ai_spend_mtd_usd?: number; ai_budget_usd?: number | null };
        const budget = Number(r.ai_budget_usd) > 0 ? Number(r.ai_budget_usd) : serverEnv.monthlyBudgetDefault;
        return { monthToDateUsd: Number(r.ai_spend_mtd_usd) || 0, budgetUsd: budget };
      }),
    errors: () =>
      once("errors", async () => {
        const { data, count, error } = await admin.from("app_error_logs").select("category", { count: "exact" }).gte("created_at", hourAgo).limit(1000);
        if (error) throw new Error(`app_error_logs: ${error.message}`);
        const byCat = new Map<string, number>();
        for (const r of data ?? []) byCat.set(r.category as string, (byCat.get(r.category as string) ?? 0) + 1);
        return {
          errorsLastHour: count ?? (data ?? []).length,
          topCategories: [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([category, c]) => ({ category, count: c })),
        };
      }),
    refunds: () =>
      once("refunds", async () => {
        const { data, count, error } = await admin
          .from("revenue_transactions")
          .select("gross_usd", { count: "exact" })
          .eq("is_refund", true)
          .eq("environment", "PRODUCTION")
          .gte("occurred_at", dayAgo)
          .limit(1000);
        if (error) throw new Error(`revenue_transactions: ${error.message}`);
        return { refundsLast24h: count ?? (data ?? []).length, refundedUsd: (data ?? []).reduce((s, r) => s + Math.abs(Number(r.gross_usd) || 0), 0) };
      }),
    webhooks: () =>
      once("webhooks", async () => {
        const [{ count, error }, rc, rs] = await Promise.all([
          admin.from("revenuecat_events").select("id", { count: "exact", head: true }).not("error", "is", null).gte("received_at", dayAgo),
          getState<WebhookRunState>("run:revenuecat_webhook"),
          getState<WebhookRunState>("run:resend_webhook"),
        ]);
        if (error) throw new Error(`revenuecat_events: ${error.message}`);
        return { revenuecatEventErrors24h: count ?? 0, revenuecatRun: rc, resendRun: rs };
      }),
    /** subscription_started events after `since` (oldest cursor of everyone who wants them). */
    newPaid: (since: string) =>
      once(`paid:${since}`, async (): Promise<NewPaidEvent[]> => {
        const { data, error } = await admin
          .from("events")
          .select("user_id, occurred_at, props")
          .eq("name", "subscription_started")
          .gt("occurred_at", since)
          .lte("occurred_at", now.toISOString())
          .order("occurred_at", { ascending: true })
          .limit(500);
        if (error) throw new Error(`events: ${error.message}`);
        const ids = [...new Set((data ?? []).map((e) => e.user_id as string | null).filter((x): x is string => Boolean(x)))];
        const emails = new Map<string, string>();
        if (ids.length) {
          const { data: profs } = await admin.from("profiles").select("id, email").in("id", ids);
          for (const p of profs ?? []) emails.set(p.id as string, p.email as string);
        }
        return (data ?? []).map((e) => {
          const props = (e.props ?? {}) as { price_usd?: unknown };
          const price = Number(props.price_usd);
          return {
            userId: (e.user_id as string | null) ?? null,
            email: e.user_id ? (emails.get(e.user_id as string) ?? null) : null,
            occurredAt: new Date(e.occurred_at as string).toISOString(),
            priceUsd: Number.isFinite(price) ? price : null,
          };
        });
      }),
  };
}

type Signals = ReturnType<typeof signalLoader>;

async function evaluate(key: AlertKey, s: Signals, now: Date, last: LastAlerts, minCursor: string | null): Promise<{ alert: AlertMessage | null; nextCursor?: string }> {
  const settings = await s.settings();
  switch (key) {
    case "ai_budget":
      return { alert: evaluateAiBudget({ ...(await s.aiBudget()), thresholdPct: settings.alerts.aiBudgetPct }) };
    case "error_spike":
      return { alert: evaluateErrorSpike({ ...(await s.errors()), threshold: settings.alerts.errorsPerHour }) };
    case "refund_spike":
      return { alert: evaluateRefundSpike({ ...(await s.refunds()), threshold: settings.alerts.refundsPerDay }) };
    case "webhook_failures":
      return { alert: evaluateWebhookFailures({ ...(await s.webhooks()), now }) };
    case "new_paid": {
      const cursor = newPaidCursor(last, now);
      const events = (await s.newPaid(minCursor ?? cursor)).filter((e) => new Date(e.occurredAt).getTime() > new Date(cursor).getTime());
      return { alert: evaluateNewPaid({ events, cursor }), nextCursor: latestEventAt(events, cursor) };
    }
  }
}

/** Run digests + alerts for every active Owner/Staff member until `deadline` (epoch ms). */
export async function runAdminDigests(deadline: number, now = new Date()): Promise<DigestRunCounts> {
  const counts = emptyDigestCounts();
  const admin = createAdminClient();
  const { data: people, error } = await admin.from("profiles").select("id, email, display_name, timezone").in("role", ["staff", "super_admin"]).eq("status", "active");
  if (error) throw new Error(`profiles: ${error.message}`);
  const staff = (people ?? []) as Person[];
  counts.people = staff.length;
  if (!staff.length) return counts;

  // Default rows for members who never opened Settings → My notifications.
  const ids = staff.map((p) => p.id);
  const { data: existing } = await admin.from("admin_notification_settings").select("user_id").in("user_id", ids);
  const have = new Set((existing ?? []).map((r) => r.user_id as string));
  const missing = ids.filter((id) => !have.has(id));
  if (missing.length) {
    await admin.from("admin_notification_settings").upsert(missing.map((user_id) => ({ user_id })), { onConflict: "user_id", ignoreDuplicates: true });
    counts.createdSettings = missing.length;
  }
  const { data: rows, error: sErr } = await admin
    .from("admin_notification_settings")
    .select("user_id, digest_frequency, digest_channel, send_hour, weekly_day, alerts, last_digest_at, last_alerts")
    .in("user_id", ids);
  if (sErr) throw new Error(`admin_notification_settings: ${sErr.message}`);
  const settingsBy = new Map(((rows ?? []) as SettingsRow[]).map((r) => [r.user_id, r]));

  const signals = signalLoader(now);
  // Earliest new-paid cursor among this run's people, so one query serves everyone.
  let minCursor: string | null = null;
  for (const p of staff) {
    const r = settingsBy.get(p.id);
    if (r?.alerts?.new_paid) {
      const c = newPaidCursor(r.last_alerts ?? {}, now);
      if (!minCursor || c < minCursor) minCursor = c;
    }
  }

  const digestData = new Map<string, Promise<{ kpis: KpiSummary; revenue: RevenueSummary | null }>>();
  const loadDigest = (period: DigestPeriod) => {
    const k = `${period.start}|${period.end}`;
    if (!digestData.has(k)) {
      digestData.set(
        k,
        (async () => {
          const [kpis, revenue] = await Promise.all([getKpiSummary(period), getRevenueSummary(period).catch(() => null)]);
          return { kpis, revenue };
        })(),
      );
    }
    return digestData.get(k)!;
  };
  const hourBucket = now.toISOString().slice(0, 13);

  for (const person of staff) {
    if (Date.now() > deadline) {
      counts.deadlineHit = true;
      break;
    }
    const s = settingsBy.get(person.id);
    if (!s) continue;
    const patch: Record<string, unknown> = {};

    // Digest
    if (s.digest_frequency !== "off" && isDigestDue(s, now, person.timezone, s.last_digest_at)) {
      counts.digestsDue++;
      try {
        const period = digestPeriod(s.digest_frequency, now, person.timezone);
        const { kpis, revenue } = await loadDigest(period);
        const msg = renderDigest(buildDigestContent(period, kpis, revenue), opsEnv.adminUrl, person.display_name);
        // The hour bucket lets a failed send retry next hour without tripping the idempotency key.
        const outcome = await deliver(person, s.digest_channel, msg, `admin-digest:${person.id}:${period.key}:${hourBucket}`);
        if (outcome === "sent") counts.digestsSent++;
        else if (outcome === "skipped") counts.digestsSkipped++;
        else counts.digestsFailed++;
        if (outcome !== "failed") patch.last_digest_at = now.toISOString();
      } catch (e) {
        counts.digestsFailed++;
        console.error("[admin-digests] digest failed", (e as Error).message);
      }
    }

    // Alerts
    let last: LastAlerts = { ...(s.last_alerts ?? {}) };
    let alertsChanged = false;
    for (const key of ALERT_KEYS) {
      if (!s.alerts?.[key]) continue;
      if (isCoolingDown(last, key, now)) continue;
      if (Date.now() > deadline) {
        counts.deadlineHit = true;
        break;
      }
      try {
        const { alert, nextCursor } = await evaluate(key, signals, now, last, minCursor);
        if (!alert) {
          // Nothing new: still move the new-paid cursor forward so old events never alert later.
          if (key === "new_paid" && !last[NEW_PAID_CURSOR]) {
            last = { ...last, [NEW_PAID_CURSOR]: newPaidCursor(last, now) };
            alertsChanged = true;
          }
          continue;
        }
        counts.alertsTriggered++;
        const outcome = await deliver(person, s.digest_channel, renderAlert(alert, opsEnv.adminUrl), `admin-alert:${person.id}:${key}:${hourBucket}`);
        if (outcome === "sent") counts.alertsSent++;
        else if (outcome === "skipped") counts.alertsSkipped++;
        else counts.alertsFailed++;
        if (outcome !== "failed") {
          last = markAlertSent(last, key, now);
          if (key === "new_paid" && nextCursor) last[NEW_PAID_CURSOR] = nextCursor;
          alertsChanged = true;
        }
      } catch (e) {
        counts.alertsFailed++;
        console.error("[admin-digests] alert failed", key, (e as Error).message);
      }
    }
    if (alertsChanged) patch.last_alerts = last;

    if (Object.keys(patch).length) {
      const { error: uErr } = await admin.from("admin_notification_settings").update(patch).eq("user_id", person.id);
      if (uErr) console.error("[admin-digests] settings update failed", uErr.code);
    }
  }
  return counts;
}
