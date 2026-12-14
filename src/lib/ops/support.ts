import "server-only";
import { z } from "zod";
import { HttpError } from "../api";
import { opsEnv, opsIntegrations } from "../env";
import { createAdminClient } from "../supabase/server";
import { audit } from "./audit";
import type { OpsContext } from "./auth";

/**
 * Support inbox: the existing public.support_messages (written by the app's
 * feedback page) plus public.support_replies. Status changes reuse the same
 * unread/read/resolved fields as /api/admin/support/[id]. Replies are emailed
 * to the user through Resend when it's configured (logged in message_log as
 * category "admin"), otherwise saved as an internal note with a mailto fallback.
 */

export const SUPPORT_STATUSES = ["unread", "read", "resolved"] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

export const supportStatusSchema = z.object({ status: z.enum(SUPPORT_STATUSES), reason: z.string().trim().max(500).optional() });
export const supportReplySchema = z.object({
  body: z.string().trim().min(1, "Write a reply first.").max(5000),
  /** false = save as an internal note only. */
  send_email: z.boolean().default(true),
  /** Mark the message resolved after replying. */
  resolve: z.boolean().default(false),
});

export interface SupportMessageRow {
  id: string;
  user_id: string;
  category: string;
  body: string;
  page: string | null;
  status: SupportStatus;
  created_at: string;
  read_at: string | null;
  resolved_at: string | null;
}

export interface SupportReplyRow {
  id: string;
  message_id: string;
  author_email: string | null;
  body: string;
  delivery: "email" | "note";
  email_status: string | null;
  created_at: string;
}

const MESSAGE_COLS = "id, user_id, category, body, page, status, created_at, read_at, resolved_at";
const REPLY_COLS = "id, message_id, author_email, body, delivery, email_status, created_at";

/** Replies for a set of messages, grouped by message id (oldest first). */
export async function repliesFor(messageIds: string[]): Promise<Map<string, SupportReplyRow[]>> {
  const out = new Map<string, SupportReplyRow[]>();
  if (!messageIds.length) return out;
  const { data, error } = await createAdminClient().from("support_replies").select(REPLY_COLS).in("message_id", messageIds.slice(0, 200)).order("created_at");
  // Before this module's migration runs there are no replies yet.
  if (error) return out;
  for (const r of (data ?? []) as SupportReplyRow[]) out.set(r.message_id, [...(out.get(r.message_id) ?? []), r]);
  return out;
}

export async function getSupportMessage(id: string): Promise<SupportMessageRow> {
  const { data, error } = await createAdminClient().from("support_messages").select(MESSAGE_COLS).eq("id", id).maybeSingle();
  if (error) throw new HttpError(500, "lookup_failed", "Couldn't load that message.");
  if (!data) throw new HttpError(404, "not_found", "Message not found.");
  return data as SupportMessageRow;
}

/** All support messages (with replies) for one user, newest first. */
export async function userSupportThreads(userId: string) {
  const { data, error } = await createAdminClient().from("support_messages").select(MESSAGE_COLS).eq("user_id", userId).order("created_at", { ascending: false }).limit(100);
  if (error) throw new HttpError(500, "lookup_failed", "Couldn't load support messages.");
  const rows = (data ?? []) as SupportMessageRow[];
  const replies = await repliesFor(rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, replies: replies.get(r.id) ?? [] }));
}

/** Set unread/read/resolved (same fields the legacy admin inbox uses). Audited. */
export async function setSupportStatus(ctx: OpsContext, id: string, status: SupportStatus, req?: Request, reason?: string | null) {
  const before = await getSupportMessage(id);
  if (before.status === status) return before;
  const now = new Date().toISOString();
  const patch = { status, read_at: status === "unread" ? null : (before.read_at ?? now), resolved_at: status === "resolved" ? now : null };
  const { error } = await createAdminClient().from("support_messages").update(patch).eq("id", id);
  if (error) throw new HttpError(500, "update_failed", "Couldn't update the message.");
  await audit(ctx, { action: "support.status", targetType: "support_message", targetId: id, before: { status: before.status }, after: { status }, reason: reason ?? null }, req);
  return { ...before, ...patch };
}

const CATEGORY_LABEL: Record<string, string> = { question: "question", bug: "bug report", idea: "idea", other: "message" };

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Subject line for a reply (exported for tests). */
export function replySubject(category: string): string {
  return `Re: your Point & Eat ${CATEGORY_LABEL[category] ?? "message"}`;
}

async function sendReplyEmail(to: string, subject: string, text: string): Promise<{ ok: true; id: string | null } | { ok: false; error: string }> {
  try {
    const res = await fetch(`${opsEnv.resendApiBase}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${opsEnv.resendApiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: opsEnv.emailFrom,
        to: [to],
        reply_to: opsEnv.emailReplyTo ?? undefined,
        subject,
        text,
        html: `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.5;color:#0f172a">${escapeHtml(text).replace(/\n/g, "<br>")}</div>`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) return { ok: false, error: (json.message ?? `HTTP ${res.status}`).slice(0, 300) };
    return { ok: true, id: json.id ?? null };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message.slice(0, 300) : "send failed" };
  }
}

/**
 * Reply to a support message. Emails the user when possible; always stores the
 * reply; marks the message read (or resolved). Audited as "support.reply".
 */
export async function replyToSupport(ctx: OpsContext, id: string, input: z.infer<typeof supportReplySchema>, req?: Request) {
  const admin = createAdminClient();
  const msg = await getSupportMessage(id);
  const { data: user } = await admin.from("profiles").select("id, email, display_name").eq("id", msg.user_id).maybeSingle();

  let delivery: "email" | "note" = "note";
  let emailStatus: string | null = null;
  let messageLogId: string | null = null;
  if (input.send_email) {
    const email = (user?.email as string | undefined)?.toLowerCase();
    if (!email) emailStatus = "no_email";
    else if (!opsIntegrations.email) emailStatus = "not_configured";
    else {
      const { data: sup } = await admin.from("email_suppressions").select("email").eq("email", email).maybeSingle();
      if (sup) emailStatus = "suppressed";
      else {
        const first = (user?.display_name as string | null)?.split(" ")[0];
        const text = `${first ? `Hi ${first},` : "Hi,"}\n\n${input.body}\n\n— ${ctx.profile.display_name ?? "The Point & Eat team"}, Point & Eat\n\n> ${msg.body.slice(0, 1000).replace(/\n/g, "\n> ")}`;
        const subject = replySubject(msg.category);
        const sent = await sendReplyEmail(email, subject, text);
        emailStatus = sent.ok ? "sent" : "failed";
        delivery = sent.ok ? "email" : "note";
        const { data: log } = await admin
          .from("message_log")
          .insert({
            user_id: msg.user_id,
            to_email: email,
            channel: "email",
            category: "admin",
            subject,
            provider_id: sent.ok ? sent.id : null,
            status: sent.ok ? "sent" : "failed",
            error: sent.ok ? null : sent.error,
            sent_at: sent.ok ? new Date().toISOString() : null,
          })
          .select("id")
          .maybeSingle();
        messageLogId = (log?.id as string | undefined) ?? null;
      }
    }
  }

  const { data: reply, error } = await admin
    .from("support_replies")
    .insert({ message_id: id, user_id: msg.user_id, author_id: ctx.profile.id, author_email: ctx.profile.email, body: input.body, delivery, email_status: emailStatus, message_log_id: messageLogId })
    .select(REPLY_COLS)
    .single();
  if (error) {
    if (error.code === "42P01") throw new HttpError(503, "not_migrated", "Run the admin customers migration to enable replies.");
    throw new HttpError(500, "reply_failed", "Couldn't save the reply.");
  }

  const nextStatus: SupportStatus = input.resolve ? "resolved" : msg.status === "unread" ? "read" : msg.status;
  if (nextStatus !== msg.status) {
    const now = new Date().toISOString();
    await admin
      .from("support_messages")
      .update({ status: nextStatus, read_at: msg.read_at ?? now, resolved_at: nextStatus === "resolved" ? now : null })
      .eq("id", id);
  }
  await audit(
    ctx,
    { action: "support.reply", targetType: "support_message", targetId: id, before: { status: msg.status }, after: { status: nextStatus, delivery, email_status: emailStatus, reply_id: (reply as SupportReplyRow).id } },
    req,
  );
  return { reply: reply as SupportReplyRow, status: nextStatus, emailStatus, mailto: user?.email ? `mailto:${user.email}?subject=${encodeURIComponent(replySubject(msg.category))}&body=${encodeURIComponent(input.body)}` : null };
}
