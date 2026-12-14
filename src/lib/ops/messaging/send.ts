import "server-only";
import { HttpError } from "../../api";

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

export async function sendEmail(_args: SendEmailArgs): Promise<SendResult> {
  throw new HttpError(501, "not_implemented", "Email sending isn't built yet.");
}

export async function sendPush(_args: SendPushArgs): Promise<SendResult> {
  throw new HttpError(501, "not_implemented", "Push sending isn't built yet.");
}

/** Re-send a previously logged message to the same user (Staff + Owner, transactional resend). */
export async function resendMessage(_messageLogId: string): Promise<SendResult> {
  throw new HttpError(501, "not_implemented", "Resend isn't built yet.");
}

/** Marketing frequency cap + quiet hours for one user and channel. */
export async function checkMarketingGate(_userId: string, _channel: "email" | "push", _now: Date = new Date()): Promise<Gate> {
  throw new HttpError(501, "not_implemented", "Send gate isn't built yet.");
}
