import { NextResponse } from "next/server";
import { opsEnv } from "@/lib/env";
import { track, type EventName } from "@/lib/events";
import { verifySvix } from "@/lib/ops/messaging/svix";
import { markRun } from "@/lib/ops/state";
import { createAdminClient } from "@/lib/supabase/server";

/**
 * Resend delivery webhooks (Svix-signed). Updates message_log by provider id,
 * auto-suppresses hard bounces and complaints, and writes email_* events.
 */
export const dynamic = "force-dynamic";

const RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, opened: 3, clicked: 4, bounced: 5, complained: 6 };

interface ResendEvent {
  type?: string;
  created_at?: string;
  data?: {
    email_id?: string;
    to?: string[] | string;
    bounce?: { type?: string; subType?: string; message?: string };
    click?: { link?: string };
  };
}

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  const secret = opsEnv.resendWebhookSecret;
  if (!secret) return json({ error: "Resend webhook isn't configured." }, 503);
  const raw = await req.text();
  if (raw.length > 512_000) return json({ error: "Too large." }, 413);
  const check = verifySvix({ id: req.headers.get("svix-id"), timestamp: req.headers.get("svix-timestamp"), signature: req.headers.get("svix-signature") }, raw, secret);
  if (!check.ok) {
    await markRun("resend_webhook", { rejected: check.reason }, `Signature rejected: ${check.reason}`);
    return json({ error: "Invalid signature." }, 401);
  }
  let evt: ResendEvent;
  try {
    evt = JSON.parse(raw) as ResendEvent;
  } catch {
    return json({ error: "Invalid JSON." }, 400);
  }
  try {
    const result = await handle(evt);
    await markRun("resend_webhook", { type: evt.type ?? null, matched: result.matched });
    return json({ ok: true, ...result });
  } catch (e) {
    const msg = (e as Error).message ?? "error";
    await markRun("resend_webhook", { type: evt.type ?? null }, msg);
    // 500 → Svix retries later.
    return json({ error: "Processing failed." }, 500);
  }
}

async function handle(evt: ResendEvent): Promise<{ matched: boolean }> {
  const providerId = evt.data?.email_id;
  const type = evt.type ?? "";
  if (!providerId || !type.startsWith("email.")) return { matched: false };
  const admin = createAdminClient();
  const { data: row } = await admin.from("message_log").select("id, user_id, to_email, status, category").eq("provider_id", providerId).maybeSingle();
  const at = evt.created_at && !Number.isNaN(Date.parse(evt.created_at)) ? new Date(evt.created_at).toISOString() : new Date().toISOString();
  const toList = Array.isArray(evt.data?.to) ? evt.data?.to : evt.data?.to ? [evt.data.to] : [];
  const email = (row?.to_email ?? toList[0] ?? "").toLowerCase().trim();

  const bounceType = (evt.data?.bounce?.type ?? "").toLowerCase();
  const hardBounce = type === "email.bounced" && (bounceType === "permanent" || bounceType === "hard" || bounceType === "");
  const next: { status?: string; column?: string; event?: EventName } = (() => {
    switch (type) {
      case "email.sent":
        return { status: "sent", column: "sent_at" };
      case "email.delivered":
        return { status: "delivered", column: "delivered_at", event: "email_delivered" };
      case "email.opened":
        return { status: "opened", column: "opened_at", event: "email_opened" };
      case "email.clicked":
        return { status: "clicked", column: "clicked_at", event: "email_clicked" };
      case "email.bounced":
        return hardBounce ? { status: "bounced", column: "bounced_at", event: "email_bounced" } : {};
      case "email.complained":
        return { status: "complained", column: "complained_at", event: "email_complained" };
      default:
        return {};
    }
  })();

  if (row) {
    const patch: Record<string, unknown> = {};
    if (next.column) {
      // First occurrence only: keep the earliest timestamp.
      const { data: cur } = await admin.from("message_log").select(next.column).eq("id", row.id).maybeSingle();
      if (!(cur as Record<string, unknown> | null)?.[next.column]) patch[next.column] = at;
    }
    if (next.status && (RANK[next.status] ?? 0) > (RANK[row.status as string] ?? 0)) patch.status = next.status;
    if (type === "email.delivery_delayed") patch.error = "Delivery delayed (Resend is retrying).";
    if (type === "email.bounced" && !hardBounce) patch.error = `Soft bounce: ${(evt.data?.bounce?.message ?? evt.data?.bounce?.subType ?? "temporary").slice(0, 200)}`;
    if (type === "email.bounced" && hardBounce) patch.error = `Bounced: ${(evt.data?.bounce?.message ?? "permanent").slice(0, 200)}`;
    if (Object.keys(patch).length) await admin.from("message_log").update(patch).eq("id", row.id);
    if (next.event && row.user_id) {
      await track(row.user_id as string, next.event, { message_id: row.id as string, category: row.category as string }, { source: "resend", occurredAt: at, dedupeKey: `${next.event}:${row.id}` });
    }
  }

  // Hard bounces and complaints block every future email to that address.
  if ((hardBounce || type === "email.complained") && email && /^[^\s@]+@[^\s@]+$/.test(email)) {
    let userId = (row?.user_id as string | null) ?? null;
    if (!userId) {
      const { data: p } = await admin.from("profiles").select("id").eq("email", email).maybeSingle();
      userId = (p?.id as string | undefined) ?? null;
    }
    await admin
      .from("email_suppressions")
      .upsert(
        { email, user_id: userId, reason: type === "email.complained" ? "complaint" : "bounce", detail: (evt.data?.bounce?.message ?? type).slice(0, 500) },
        { onConflict: "email", ignoreDuplicates: true },
      );
    if (!row && userId) {
      const name: EventName = type === "email.complained" ? "email_complained" : "email_bounced";
      await track(userId, name, { provider_id: providerId.slice(0, 200) }, { source: "resend", occurredAt: at, dedupeKey: `${name}:${providerId}` });
    }
  }
  return { matched: Boolean(row) };
}
