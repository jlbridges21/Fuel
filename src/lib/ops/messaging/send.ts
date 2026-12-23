import "server-only";
import { HttpError, logAppError } from "../../api";
import { opsEnv, opsIntegrations, serverEnv } from "../../env";
import { track } from "../../events";
import { sendPush as deliverPush, type PushSubRow } from "../../push";
import { createAdminClient } from "../../supabase/server";
import { blocksSchema, type Block, type TemplateCategory } from "./blocks";
import { marketingGate } from "./gate";
import { mergeValuesFor, type MergeFacts } from "./merge";
import { MissingPostalAddressError, renderEmail } from "./render";
import { addressOf, sendViaResend } from "./resend";
import { cancelSurveyUrl, unsubscribePageUrl, unsubscribePostUrl, unsubscribeToken } from "./tokens";

/**
 * CONTRACT — implemented by the messaging module. Every send goes through
 * here and is written to public.message_log.
 *  - sendEmail/sendPush ALWAYS enforce: disabled accounts, hard suppressions,
 *    and (marketing only) the user's unsubscribe.
 *  - Frequency caps and quiet hours are NOT applied here; automations and
 *    broadcasts call checkMarketingGate() first and defer/skip on its answer.
 */
export type MessageCategory = "marketing" | "transactional" | "test" | "admin";
export type SkipReason =
  | "unsubscribed"
  | "suppressed"
  | "no_email"
  | "no_push_subscription"
  | "not_configured"
  | "capped"
  | "quiet_hours"
  | "duplicate"
  | "disabled_account"
  | "missing_template";

export interface FlowRef {
  flowId: string;
  versionId: string;
  enrollmentId: string;
  nodeId: string;
}

export interface SendEmailArgs {
  userId: string | null;
  /** Only for sends without a user (tests to an admin, digests). */
  to?: string;
  templateId: string;
  category?: MessageCategory;
  flow?: FlowRef;
  broadcastId?: string;
  /** Same key twice → the second call returns status "skipped" / reason "duplicate". */
  idempotencyKey?: string;
  /** Extra merge-tag values (override the user's facts). */
  vars?: Record<string, string | number>;
}

export interface SendPushArgs {
  userId: string;
  title: string;
  body: string;
  url: string;
  category?: MessageCategory;
  flow?: FlowRef;
  broadcastId?: string;
  idempotencyKey?: string;
}

export interface SendResult {
  status: "sent" | "skipped" | "failed";
  /** message_log id */
  messageId?: string;
  skipReason?: SkipReason;
  error?: string;
}

export type Gate = { allowed: true } | { allowed: false; reason: "capped" | "quiet_hours"; retryAt: Date };

/* ------------------------------------------------------------------------- */

interface LogRow {
  user_id: string | null;
  to_email?: string | null;
  channel: "email" | "push";
  category: MessageCategory;
  template_id?: string | null;
  subject?: string | null;
  flow?: FlowRef;
  broadcast_id?: string | null;
  idempotency_key?: string | null;
  meta?: Record<string, unknown> | null;
}

type Inserted = { id: string; duplicate: false } | { id: string | undefined; duplicate: true };

async function insertLog(row: LogRow, initial: { status: "queued" | "skipped"; skip_reason?: SkipReason } = { status: "queued" }): Promise<Inserted> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("message_log")
    .insert({
      user_id: row.user_id,
      to_email: row.to_email ?? null,
      channel: row.channel,
      category: row.category,
      template_id: row.template_id ?? null,
      subject: row.subject?.slice(0, 300) ?? null,
      flow_id: row.flow?.flowId ?? null,
      version_id: row.flow?.versionId ?? null,
      enrollment_id: row.flow?.enrollmentId ?? null,
      node_id: row.flow?.nodeId ?? null,
      broadcast_id: row.broadcast_id ?? null,
      idempotency_key: row.idempotency_key ?? null,
      status: initial.status,
      skip_reason: initial.skip_reason ?? null,
      meta: row.meta ?? null,
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505" && row.idempotency_key) {
      const { data: existing } = await admin.from("message_log").select("id").eq("idempotency_key", row.idempotency_key).maybeSingle();
      return { id: existing?.id as string | undefined, duplicate: true };
    }
    throw new Error(`message_log insert failed: ${error.message}`);
  }
  return { id: data.id as string, duplicate: false };
}

async function finish(id: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await createAdminClient().from("message_log").update(patch).eq("id", id).eq("status", "queued");
  if (error) console.error("[messaging] message_log update failed", error.code);
}

async function skip(id: string, reason: SkipReason, error?: string): Promise<SendResult> {
  await finish(id, { status: "skipped", skip_reason: reason, ...(error ? { error: error.slice(0, 500) } : {}) });
  return { status: "skipped", messageId: id, skipReason: reason, ...(error ? { error } : {}) };
}

async function fail(id: string, error: string): Promise<SendResult> {
  await finish(id, { status: "failed", error: error.slice(0, 500) });
  return { status: "failed", messageId: id, error };
}

const duplicate = (id: string | undefined): SendResult => ({ status: "skipped", messageId: id, skipReason: "duplicate" });

/** Write a skipped row without trying to send (capped/quiet hours in broadcasts and flows). */
export async function logSkippedMessage(row: LogRow, reason: SkipReason): Promise<SendResult> {
  const ins = await insertLog(row, { status: "skipped", skip_reason: reason });
  if (ins.duplicate) return duplicate(ins.id);
  return { status: "skipped", messageId: ins.id, skipReason: reason };
}

interface Recipient {
  email: string | null;
  disabled: boolean;
  exists: boolean;
}

async function loadRecipient(userId: string): Promise<Recipient> {
  const { data } = await createAdminClient().from("profiles").select("email, status").eq("id", userId).maybeSingle();
  if (!data) return { email: null, disabled: false, exists: false };
  return { email: (data.email as string | null)?.toLowerCase() ?? null, disabled: data.status === "disabled", exists: true };
}

async function isSuppressed(email: string): Promise<boolean> {
  const { data } = await createAdminClient().from("email_suppressions").select("email").eq("email", email.toLowerCase()).maybeSingle();
  return Boolean(data);
}

async function isUnsubscribed(userId: string): Promise<boolean> {
  const { data } = await createAdminClient().from("email_preferences").select("marketing_opt_in").eq("user_id", userId).maybeSingle();
  return data ? data.marketing_opt_in === false : false;
}

export async function loadFacts(userId: string): Promise<MergeFacts | null> {
  const { data } = await createAdminClient().rpc("user_facts_for", { p_user: userId });
  const row = (Array.isArray(data) ? data[0] : data) as MergeFacts | undefined;
  return row ?? null;
}

export interface TemplateRow {
  id: string;
  name: string;
  category: TemplateCategory;
  subject: string;
  preheader: string | null;
  blocks: Block[];
  archived: boolean;
}

export async function loadTemplate(id: string): Promise<TemplateRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await createAdminClient().from("email_templates").select("id, name, category, subject, preheader, blocks, archived").eq("id", id).maybeSingle();
  if (!data) return null;
  const blocks = blocksSchema.safeParse(data.blocks);
  return { ...(data as TemplateRow), blocks: blocks.success ? blocks.data : [] };
}

/** Merge values for one user (facts + links + vars). */
export async function mergeValuesForUser(userId: string | null, vars?: Record<string, string | number>, messageId?: string) {
  const facts = userId ? await loadFacts(userId) : null;
  const links: Record<string, string> = {};
  if (userId) {
    try {
      links.cancel_survey_url = cancelSurveyUrl(userId);
      links.unsubscribe_url = unsubscribePageUrl(unsubscribeToken(userId, messageId));
    } catch {
      /* no signing secret: links stay empty */
    }
  }
  return mergeValuesFor(facts, { appUrl: serverEnv.appUrl, vars: { ...links, ...(vars ?? {}) } });
}

function tags(category: MessageCategory, messageId: string, extra: { flowId?: string; broadcastId?: string; templateId?: string }) {
  const t = [
    { name: "category", value: category },
    { name: "message", value: messageId },
  ];
  if (extra.flowId) t.push({ name: "flow", value: extra.flowId });
  if (extra.broadcastId) t.push({ name: "broadcast", value: extra.broadcastId });
  if (extra.templateId) t.push({ name: "template", value: extra.templateId });
  return t;
}

export async function sendEmail(args: SendEmailArgs): Promise<SendResult> {
  const tpl = await loadTemplate(args.templateId);
  const category: MessageCategory = args.category ?? tpl?.category ?? "marketing";
  const base: LogRow = {
    user_id: args.userId,
    channel: "email",
    category,
    template_id: tpl?.id ?? null,
    subject: tpl?.subject ?? null,
    flow: args.flow,
    broadcast_id: args.broadcastId ?? null,
    idempotency_key: args.idempotencyKey ?? null,
    meta: args.vars ? { vars: args.vars } : null,
  };
  const ins = await insertLog(base);
  if (ins.duplicate) return duplicate(ins.id);
  const id = ins.id;

  try {
    if (!tpl || tpl.archived) return await skip(id, "missing_template");

    // Recipient + hard blocks.
    let to = args.to?.trim().toLowerCase() || null;
    if (args.userId) {
      const r = await loadRecipient(args.userId);
      if (r.disabled) return await skip(id, "disabled_account");
      to = to ?? r.email;
    }
    if (!to || !/^[^\s@]+@[^\s@]+$/.test(to)) return await skip(id, "no_email");
    await createAdminClient().from("message_log").update({ to_email: to }).eq("id", id);
    if (await isSuppressed(to)) return await skip(id, "suppressed");
    const isMarketing = category === "marketing";
    if (isMarketing && args.userId && (await isUnsubscribed(args.userId))) return await skip(id, "unsubscribed");

    // Configuration.
    if (!opsIntegrations.email) return await skip(id, "not_configured", "RESEND_API_KEY and EMAIL_FROM are required.");
    // Marketing footer (address + unsubscribe) if either the send or its template is marketing.
    const isTest = category === "test";
    const footer: TemplateCategory = isMarketing || tpl.category === "marketing" ? "marketing" : "transactional";
    if (isMarketing && !opsEnv.companyPostalAddress) return await skip(id, "not_configured", "COMPANY_POSTAL_ADDRESS is required for marketing email.");
    if (isMarketing && !args.userId) return await skip(id, "no_email", "Marketing email needs a user to unsubscribe.");

    let unsubToken: string | null = null;
    if (args.userId && (isMarketing || tpl.category === "marketing")) {
      try {
        unsubToken = unsubscribeToken(args.userId, id);
      } catch {
        if (isMarketing) return await skip(id, "not_configured", "Set EMAIL_UNSUBSCRIBE_SECRET (or CRON_SECRET) to sign unsubscribe links.");
      }
    }

    const values = await mergeValuesForUser(args.userId, args.vars, id);
    let rendered;
    try {
      rendered = renderEmail(
        { subject: tpl.subject, preheader: tpl.preheader, blocks: tpl.blocks, category: footer },
        values,
        { appUrl: serverEnv.appUrl, postalAddress: isTest ? null : opsEnv.companyPostalAddress, unsubscribeUrl: unsubToken ? unsubscribePageUrl(unsubToken) : null, preview: isTest },
      );
    } catch (e) {
      if (e instanceof MissingPostalAddressError) return await skip(id, "not_configured", e.message);
      throw e;
    }

    const headers: Record<string, string> = {};
    if (isMarketing && unsubToken) {
      const mailto = addressOf(opsEnv.emailReplyTo) ?? addressOf(opsEnv.emailFrom);
      headers["List-Unsubscribe"] = `<${unsubscribePostUrl(unsubToken)}>${mailto ? `, <mailto:${mailto}?subject=unsubscribe>` : ""}`;
      headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
    }

    const { id: providerId } = await sendViaResend({
      from: opsEnv.emailFrom!,
      to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      replyTo: opsEnv.emailReplyTo,
      headers,
      tags: tags(category, id, { flowId: args.flow?.flowId, broadcastId: args.broadcastId, templateId: tpl.id }),
      idempotencyKey: args.idempotencyKey ?? id,
    });
    await finish(id, { status: "sent", provider_id: providerId, sent_at: new Date().toISOString(), subject: rendered.subject.slice(0, 300) });
    if (args.userId) {
      await track(
        args.userId,
        "email_sent",
        { message_id: id, category, template_id: tpl.id, flow_id: args.flow?.flowId ?? null, broadcast_id: args.broadcastId ?? null },
        { dedupeKey: `email_sent:${id}` },
      );
    }
    return { status: "sent", messageId: id };
  } catch (e) {
    const msg = (e as Error).message ?? "Send failed";
    await logAppError("notification", "Email send failed", { userId: args.userId, detail: { message_id: id, error: msg.slice(0, 200) } });
    return await fail(id, msg);
  }
}

/** Email without a template (admin digests/alerts). Logged like every other send; never marketing. */
export async function sendRawEmail(args: { to: string; subject: string; html: string; text: string; userId?: string | null; category?: "admin" | "transactional"; idempotencyKey?: string }): Promise<SendResult> {
  const category = args.category ?? "admin";
  const to = args.to.trim().toLowerCase();
  const ins = await insertLog({ user_id: args.userId ?? null, to_email: to, channel: "email", category, subject: args.subject, idempotency_key: args.idempotencyKey ?? null });
  if (ins.duplicate) return duplicate(ins.id);
  const id = ins.id;
  try {
    if (!/^[^\s@]+@[^\s@]+$/.test(to)) return await skip(id, "no_email");
    if (await isSuppressed(to)) return await skip(id, "suppressed");
    if (!opsIntegrations.email) return await skip(id, "not_configured", "RESEND_API_KEY and EMAIL_FROM are required.");
    const { id: providerId } = await sendViaResend({
      from: opsEnv.emailFrom!,
      to,
      subject: args.subject,
      html: args.html,
      text: args.text,
      replyTo: opsEnv.emailReplyTo,
      tags: tags(category, id, {}),
      idempotencyKey: args.idempotencyKey ?? id,
    });
    await finish(id, { status: "sent", provider_id: providerId, sent_at: new Date().toISOString() });
    return { status: "sent", messageId: id };
  } catch (e) {
    return await fail(id, (e as Error).message ?? "Send failed");
  }
}

/** Adds ?pe_msg=<message id> so a click can be attributed (push_clicked). Keeps relative URLs relative. */
export function withPushTracking(url: string, messageId: string): string {
  const raw = url.trim() || "/";
  try {
    const relative = raw.startsWith("/") && !raw.startsWith("//");
    const u = new URL(raw, "https://placeholder.invalid");
    if (!relative && u.protocol !== "https:" && u.protocol !== "http:") return `/?pe_msg=${messageId}`;
    u.searchParams.set("pe_msg", messageId);
    return relative ? `${u.pathname}${u.search}${u.hash}` : u.toString();
  } catch {
    return `/?pe_msg=${messageId}`;
  }
}

export async function sendPush(args: SendPushArgs): Promise<SendResult> {
  const category: MessageCategory = args.category ?? "marketing";
  const title = args.title.slice(0, 120);
  const body = args.body.slice(0, 400);
  const ins = await insertLog({
    user_id: args.userId,
    channel: "push",
    category,
    subject: title,
    flow: args.flow,
    broadcast_id: args.broadcastId ?? null,
    idempotency_key: args.idempotencyKey ?? null,
    meta: { push: { title, body, url: args.url } },
  });
  if (ins.duplicate) return duplicate(ins.id);
  const id = ins.id;
  try {
    const r = await loadRecipient(args.userId);
    if (r.disabled) return await skip(id, "disabled_account");
    if (!opsIntegrations.push) return await skip(id, "not_configured", "VAPID keys are required for push.");
    const { data: subs } = await createAdminClient().from("push_subscriptions").select("*").eq("user_id", args.userId);
    if (!subs?.length) return await skip(id, "no_push_subscription");
    const results = await deliverPush(subs as PushSubRow[], { title, body, url: withPushTracking(args.url, id) });
    const delivered = results.filter((x) => x.ok).length;
    if (!delivered) {
      const reason = results.map((x) => (x.ok ? "" : x.reason)).find(Boolean) ?? "Push failed";
      return await fail(id, reason);
    }
    await finish(id, { status: "sent", sent_at: new Date().toISOString() });
    await track(args.userId, "push_sent", { message_id: id, category, devices: delivered, flow_id: args.flow?.flowId ?? null, broadcast_id: args.broadcastId ?? null }, { dedupeKey: `push_sent:${id}` });
    return { status: "sent", messageId: id };
  } catch (e) {
    return await fail(id, (e as Error).message ?? "Push failed");
  }
}

/** Re-send a previously logged message to the same user (Staff + Owner, transactional resend). */
export async function resendMessage(messageLogId: string): Promise<SendResult> {
  const { data: row } = await createAdminClient()
    .from("message_log")
    .select("id, user_id, to_email, channel, category, template_id, meta")
    .eq("id", messageLogId)
    .maybeSingle();
  if (!row) throw new HttpError(404, "not_found", "Message not found.");
  if (row.category === "marketing") throw new HttpError(400, "not_transactional", "Only transactional messages can be resent.");
  const meta = (row.meta ?? {}) as { vars?: Record<string, string | number>; push?: { title: string; body: string; url: string } };
  if (row.channel === "push") {
    if (!row.user_id || !meta.push) throw new HttpError(400, "cannot_resend", "This push can't be resent (its content wasn't stored).");
    return sendPush({ userId: row.user_id, ...meta.push, category: row.category as MessageCategory });
  }
  if (!row.template_id) throw new HttpError(400, "cannot_resend", "This email has no template to resend.");
  return sendEmail({
    userId: row.user_id,
    to: row.user_id ? undefined : (row.to_email ?? undefined),
    templateId: row.template_id,
    category: row.category as MessageCategory,
    vars: meta.vars,
  });
}

/** Marketing frequency cap + quiet hours for one user and channel. */
export async function checkMarketingGate(userId: string, channel: "email" | "push", now: Date = new Date()): Promise<Gate> {
  return marketingGate(userId, channel, now);
}
