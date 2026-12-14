import "server-only";
import { z } from "zod";
import { HttpError } from "../../api";
import { opsEnv, opsIntegrations } from "../../env";
import { createAdminClient } from "../../supabase/server";
import { getOpsSettings, markRun, type OpsSettings } from "../state";
import { estimateFromRow, type BroadcastEstimate } from "./gate-math";
import { marketingGate } from "./gate";
import { logSkippedMessage, sendEmail, sendPush, type SendResult } from "./send";

/**
 * Broadcasts: one-off sends to a saved segment. The automations cron calls
 * processDueBroadcasts() every 5 minutes; "Send now" kicks it right away too.
 * Idempotent per (broadcast, user) via message_log.idempotency_key, so
 * overlapping runs never double-send.
 */
export const pushContentSchema = z.object({
  title: z.string().trim().min(1, "Add a push title.").max(80),
  body: z.string().trim().min(1, "Add a push message.").max(240),
  url: z.string().trim().max(500).default("/"),
});
export type PushContent = z.infer<typeof pushContentSchema>;

export const broadcastInputSchema = z.object({
  name: z.string().trim().min(1, "Name the broadcast.").max(120),
  channel: z.enum(["email", "push"]),
  segment_id: z.string().uuid().nullable().optional(),
  template_id: z.string().uuid().nullable().optional(),
  push: z
    .object({ title: z.string().max(80).default(""), body: z.string().max(240).default(""), url: z.string().max(500).default("/") })
    .nullable()
    .optional(),
  category: z.enum(["marketing", "transactional"]).default("marketing"),
  apply_caps: z.boolean().default(true),
});
export type BroadcastInput = z.infer<typeof broadcastInputSchema>;

/** What still blocks sending (empty = ready). */
export async function broadcastProblems(b: Pick<BroadcastRow, "channel" | "segment_id" | "template_id" | "push" | "category">): Promise<string[]> {
  const problems: string[] = [];
  const admin = createAdminClient();
  if (!b.segment_id) problems.push("Pick a segment.");
  else {
    const { data } = await admin.from("saved_segments").select("id").eq("id", b.segment_id).maybeSingle();
    if (!data) problems.push("The segment no longer exists.");
  }
  if (b.channel === "email") {
    if (!b.template_id) problems.push("Pick an email template.");
    else {
      const { data } = await admin.from("email_templates").select("id, archived").eq("id", b.template_id).maybeSingle();
      if (!data || data.archived) problems.push("The template no longer exists.");
    }
  } else if (!pushContentSchema.safeParse(b.push).success) problems.push("Add a push title and message.");
  if (b.channel === "email" && b.category === "marketing" && !opsEnv.companyPostalAddress) problems.push("Marketing email needs COMPANY_POSTAL_ADDRESS for the footer.");
  if (!channelConfigured(b.channel)) problems.push(b.channel === "email" ? "Email isn't configured (RESEND_API_KEY, EMAIL_FROM)." : "Push isn't configured (VAPID keys).");
  return problems;
}

export interface BroadcastRow {
  id: string;
  name: string;
  channel: "email" | "push";
  segment_id: string | null;
  template_id: string | null;
  push: PushContent | null;
  category: "marketing" | "transactional";
  apply_caps: boolean;
  status: "draft" | "scheduled" | "sending" | "sent" | "cancelled" | "failed";
  scheduled_at: string | null;
  started_at: string | null;
  sent_at: string | null;
  recipients_count: number | null;
  excluded_count: number | null;
  sent_count: number;
  cursor: string | null;
  created_at: string;
  updated_at: string;
}

const PAGE = 50;

export async function loadBroadcast(id: string): Promise<BroadcastRow> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "not_found", "Broadcast not found.");
  const { data } = await createAdminClient().from("broadcasts").select("*").eq("id", id).maybeSingle();
  if (!data) throw new HttpError(404, "not_found", "Broadcast not found.");
  return data as BroadcastRow;
}
const SAFETY_MS = 4_000;

export function broadcastKey(broadcastId: string, userId: string): string {
  return `broadcast:${broadcastId}:${userId}`;
}

/** Can this channel send at all right now? */
export function channelConfigured(channel: "email" | "push"): boolean {
  return channel === "email" ? opsIntegrations.email : opsIntegrations.push;
}

/** Recipient estimate in SQL (counts only). */
export async function estimateBroadcast(b: Pick<BroadcastRow, "segment_id" | "channel" | "category" | "apply_caps">, settings?: OpsSettings): Promise<BroadcastEstimate> {
  if (!b.segment_id) return estimateFromRow(null);
  const s = settings ?? (await getOpsSettings());
  const admin = createAdminClient();
  const { data: seg } = await admin.from("saved_segments").select("rules").eq("id", b.segment_id).maybeSingle();
  if (!seg) return estimateFromRow(null);
  const { data, error } = await admin.rpc("ops_broadcast_estimate", {
    p_rules: seg.rules,
    p_channel: b.channel,
    p_category: b.category,
    p_apply_caps: b.apply_caps,
    p_cap: b.channel === "email" ? s.frequencyCap.marketingEmailsPer7d : s.frequencyCap.marketingPushPer7d,
  });
  if (error) throw new Error(`Couldn't estimate recipients: ${error.message}`);
  return estimateFromRow(Array.isArray(data) ? data[0] : data);
}

async function sendOne(b: BroadcastRow, userId: string, settings: OpsSettings): Promise<SendResult> {
  const key = broadcastKey(b.id, userId);
  if (b.category === "marketing" && b.apply_caps) {
    const gate = await marketingGate(userId, b.channel, new Date(), settings);
    // Broadcasts don't wait: capped and quiet-hours members are skipped with the reason.
    if (!gate.allowed) {
      return logSkippedMessage(
        { user_id: userId, channel: b.channel, category: b.category, broadcast_id: b.id, template_id: b.template_id, subject: b.push?.title ?? null, idempotency_key: key },
        gate.reason,
      );
    }
  }
  if (b.channel === "email") {
    return sendEmail({ userId, templateId: b.template_id!, category: b.category, broadcastId: b.id, idempotencyKey: key });
  }
  return sendPush({ userId, title: b.push!.title, body: b.push!.body, url: b.push!.url, category: b.category, broadcastId: b.id, idempotencyKey: key });
}

async function refreshCounts(id: string): Promise<number> {
  const { count } = await createAdminClient()
    .from("message_log")
    .select("id", { count: "exact", head: true })
    .eq("broadcast_id", id)
    .not("status", "in", "(queued,skipped,failed)");
  return count ?? 0;
}

async function failBroadcast(id: string, why: string) {
  await createAdminClient().from("broadcasts").update({ status: "failed" }).eq("id", id);
  await markRun("broadcasts", { broadcast_id: id }, why);
}

/**
 * Send due broadcasts until `deadlineMs`. Accepts an absolute epoch-ms deadline
 * (e.g. Date.now() + 50_000) or, if smaller than 1e12, a budget in ms from now.
 */
export async function processDueBroadcasts(deadlineMs: number): Promise<{ sent: number; broadcasts: number }> {
  const deadline = deadlineMs > 1e12 ? deadlineMs : Date.now() + deadlineMs;
  const admin = createAdminClient();
  const nowIso = new Date().toISOString();

  // Claim scheduled broadcasts whose time has come (conditional update → only one run claims each).
  const { data: due } = await admin.from("broadcasts").select("id, channel").eq("status", "scheduled").lte("scheduled_at", nowIso).limit(20);
  for (const d of due ?? []) {
    if (!channelConfigured(d.channel as "email" | "push")) continue; // stays scheduled until configured
    await admin.from("broadcasts").update({ status: "sending", started_at: nowIso }).eq("id", d.id).eq("status", "scheduled");
  }

  const { data: sending } = await admin.from("broadcasts").select("*").eq("status", "sending").order("scheduled_at", { ascending: true }).limit(20);
  const list = (sending ?? []) as BroadcastRow[];
  if (!list.length) return { sent: 0, broadcasts: 0 };

  const settings = await getOpsSettings();
  let sent = 0;
  let touched = 0;
  for (const b of list) {
    if (Date.now() > deadline - SAFETY_MS) break;
    if (!channelConfigured(b.channel)) continue;
    touched += 1;
    if (!b.segment_id) {
      await failBroadcast(b.id, "Broadcast has no segment.");
      continue;
    }
    if (b.channel === "email" && !b.template_id) {
      await failBroadcast(b.id, "Broadcast has no template.");
      continue;
    }
    if (b.channel === "push" && !pushContentSchema.safeParse(b.push).success) {
      await failBroadcast(b.id, "Broadcast push content is incomplete.");
      continue;
    }
    const { data: seg } = await admin.from("saved_segments").select("rules").eq("id", b.segment_id).maybeSingle();
    if (!seg) {
      await failBroadcast(b.id, "The broadcast's segment was deleted.");
      continue;
    }

    let cursor = b.cursor;
    let done = false;
    const concurrency = b.channel === "email" ? 2 : 6;
    while (!done && Date.now() < deadline - SAFETY_MS) {
      // Stop if someone cancelled meanwhile.
      const { data: cur } = await admin.from("broadcasts").select("status").eq("id", b.id).maybeSingle();
      if (cur?.status !== "sending") break;
      const { data: page, error } = await admin.rpc("ops_segment_member_ids", { p_rules: seg.rules, p_after: cursor, p_limit: PAGE });
      if (error) {
        await failBroadcast(b.id, `Segment query failed: ${error.message}`);
        break;
      }
      const ids = ((page ?? []) as Array<{ user_id: string }>).map((r) => r.user_id);
      let processed = 0;
      for (let i = 0; i < ids.length; i += concurrency) {
        if (Date.now() > deadline - SAFETY_MS) break;
        const group = ids.slice(i, i + concurrency);
        const results = await Promise.all(group.map((uid) => sendOne(b, uid, settings).catch((e): SendResult => ({ status: "failed", error: (e as Error).message }))));
        sent += results.filter((r) => r.status === "sent").length;
        processed = i + group.length;
        cursor = group[group.length - 1];
      }
      const finishedPage = processed === ids.length;
      done = finishedPage && ids.length < PAGE;
      const sentCount = await refreshCounts(b.id);
      await admin
        .from("broadcasts")
        .update({ cursor, sent_count: sentCount, ...(done ? { status: "sent", sent_at: new Date().toISOString() } : {}) })
        .eq("id", b.id)
        .eq("status", "sending");
      if (!finishedPage) break;
    }
  }
  if (touched) await markRun("broadcasts", { sent, broadcasts: touched });
  return { sent, broadcasts: touched };
}
