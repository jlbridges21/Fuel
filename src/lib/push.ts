import "server-only";
import * as webpush from "web-push";
import { logAppError } from "./api";
import { serverEnv } from "./env";
import { createAdminClient } from "./supabase/server";

export interface PushSubRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  failure_count?: number | null;
  user_agent?: string | null;
}

export type PushResult = { id: string; device: string; ok: true } | { id: string; device: string; ok: false; status: number | null; reason: string; removed: boolean };

let configured = false;
function configure() {
  if (configured) return;
  webpush.setVapidDetails(serverEnv.vapidSubject, serverEnv.vapidPublic!, serverEnv.vapidPrivate!);
  configured = true;
}

/** "iPhone", "Mac · Chrome", … from a stored user agent (for readable test results). */
export function deviceName(ua: string | null | undefined): string {
  const u = ua ?? "";
  const os = /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Android" : /Mac OS X/.test(u) ? "Mac" : /Windows/.test(u) ? "Windows" : "Device";
  if (os === "iPhone" || os === "iPad") return os;
  const br = /Edg\//.test(u) ? "Edge" : /Firefox\//.test(u) ? "Firefox" : /Chrome\//.test(u) ? "Chrome" : /Safari\//.test(u) ? "Safari" : "";
  return br ? `${os} · ${br}` : os;
}

function reasonFor(status: number | null, body: string): string {
  if (status === 404 || status === 410) return "This device's subscription expired. Open Reminders on it and tap Enable again.";
  if (status === 403 && /BadJwtToken|VapidPkHashMismatch/i.test(body)) return "Server push keys don't match this subscription. Turn reminders off and on again on that device.";
  if (status === 400 || status === 403) return `The push service rejected the message (${status}${body ? `: ${body.slice(0, 80)}` : ""}).`;
  if (status === 413) return "Notification too large.";
  if (status === 429) return "The push service is rate-limiting; try again in a minute.";
  return status ? `Push service error ${status}.` : "Couldn't reach the push service.";
}

/**
 * Send one payload to each subscription. Updates success/failure bookkeeping
 * and deletes subscriptions the push service says are gone (404/410).
 */
export async function sendPush(subs: PushSubRow[], payload: { title: string; body: string; url: string }, ttlSeconds = 3600): Promise<PushResult[]> {
  configure();
  const admin = createAdminClient();
  const body = JSON.stringify(payload);
  const results: PushResult[] = [];
  for (const s of subs) {
    const device = deviceName(s.user_agent);
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: ttlSeconds, urgency: "high" });
      await admin.from("push_subscriptions").update({ last_success_at: new Date().toISOString(), failure_count: 0 }).eq("id", s.id);
      results.push({ id: s.id, device, ok: true });
    } catch (e) {
      const err = e as { statusCode?: number; body?: string; message?: string };
      const status = err.statusCode ?? null;
      const removed = status === 404 || status === 410;
      if (removed) await admin.from("push_subscriptions").delete().eq("id", s.id);
      else {
        await admin.from("push_subscriptions").update({ failure_count: (s.failure_count ?? 0) + 1 }).eq("id", s.id);
        await logAppError("notification", "Push delivery failed", { userId: s.user_id, detail: { status, body: (err.body ?? err.message ?? "").slice(0, 200) } });
      }
      results.push({ id: s.id, device, ok: false, status, reason: reasonFor(status, err.body ?? ""), removed });
    }
  }
  return results;
}

/** Push a message to every active admin's devices (e.g. a new early-access request). Never throws. */
export async function notifyAdmins(payload: { title: string; body: string; url: string }): Promise<{ admins: number; delivered: number }> {
  try {
    if (!serverEnv.vapidPublic || !serverEnv.vapidPrivate) return { admins: 0, delivered: 0 };
    const admin = createAdminClient();
    const { data: admins } = await admin.from("profiles").select("id").eq("role", "super_admin").eq("status", "active");
    const ids = (admins ?? []).map((a) => a.id as string);
    if (!ids.length) return { admins: 0, delivered: 0 };
    const { data: subs } = await admin.from("push_subscriptions").select("*").in("user_id", ids);
    if (!subs?.length) return { admins: ids.length, delivered: 0 };
    const results = await sendPush(subs as PushSubRow[], payload, 86_400);
    return { admins: ids.length, delivered: results.filter((r) => r.ok).length };
  } catch (e) {
    await logAppError("notification", "Admin notification failed", { detail: { error: (e as Error).message?.slice(0, 200) } });
    return { admins: 0, delivered: 0 };
  }
}
