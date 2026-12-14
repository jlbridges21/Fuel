import "server-only";
import { createAdminClient } from "../supabase/server";
import { requestIp, type OpsContext } from "./auth";

export interface AuditEntry {
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
}

/** Strip anything large or secret-looking before it lands in the audit log. */
function sanitize(v: unknown): unknown {
  if (v === undefined) return null;
  try {
    const json = JSON.stringify(v, (k, val) => (/secret|token|password|api_?key/i.test(k) ? "[redacted]" : val));
    if (!json) return null;
    return json.length > 20_000 ? { truncated: true } : JSON.parse(json);
  } catch {
    return null;
  }
}

/** Record one admin action. Every mutating /api/ops route calls this (directly or via withAudit). */
export async function audit(ctx: OpsContext, entry: AuditEntry, req?: Request): Promise<void> {
  const row = {
    actor_id: ctx.profile.id,
    actor_email: ctx.profile.email,
    actor_role: ctx.role,
    action: entry.action.slice(0, 100),
    target_type: entry.targetType ?? null,
    target_id: entry.targetId ? String(entry.targetId).slice(0, 200) : null,
    before: sanitize(entry.before),
    after: sanitize(entry.after),
    reason: entry.reason ? entry.reason.slice(0, 500) : null,
    ip: await requestIp(req).catch(() => null),
  };
  const { error } = await createAdminClient().from("admin_audit_log").insert(row);
  if (error) console.error("[audit] insert failed", error.code);
}

/**
 * Run a mutation and audit it. `fn` returns the result plus optional
 * before/after snapshots; the audit row is written only if `fn` succeeds.
 */
export async function withAudit<T>(
  ctx: OpsContext,
  req: Request | undefined,
  entry: Omit<AuditEntry, "before" | "after">,
  fn: () => Promise<{ result: T; before?: unknown; after?: unknown }>,
): Promise<T> {
  const out = await fn();
  await audit(ctx, { ...entry, before: out.before, after: out.after }, req);
  return out.result;
}
