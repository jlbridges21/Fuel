import { deleteUserCompletely } from "@/lib/account";
import { handler, HttpError, ok, parseJson, uuid } from "@/lib/api";
import { opsIntegrations } from "@/lib/env";
import { track } from "@/lib/events";
import { audit } from "@/lib/ops/audit";
import { requireStaff, type OpsContext } from "@/lib/ops/auth";
import { reconcilePlan } from "@/lib/ops/billing/apply";
import { enrollUser, exitEnrollment } from "@/lib/ops/automations/api";
import { resendMessage } from "@/lib/ops/messaging/send";
import { assertNotLastOwner, setOpsRole } from "@/lib/ops/team";
import { canRunAction, extendedTrialLimit, userActionSchema, type UserAction } from "@/lib/ops/user-actions";
import { createAdminClient } from "@/lib/supabase/server";

type Ctx = { params: Promise<{ id: string }> };

async function userId(ctx: Ctx): Promise<string> {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid user id.");
  return id;
}

/** User 360 header: fresh facts, attribution, sign-in info. Aggregates only. */
export const GET = handler(async (_req: Request, routeCtx: Ctx) => {
  const ctx = await requireStaff();
  const id = await userId(routeCtx);
  const admin = createAdminClient();
  const { data: profile, error } = await admin.from("profiles").select("id, email, display_name, role, status, plan, trial_scan_limit, plan_updated_at, timezone, created_at").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!profile) throw new HttpError(404, "not_found", "User not found.");

  const [facts, attribution, authUser, openSupport, activeEnrollments, flows] = await Promise.all([
    admin.rpc("user_facts_for", { p_user: id }).then((r) => (Array.isArray(r.data) ? (r.data[0] ?? null) : null)),
    admin.from("user_attribution").select("*").eq("user_id", id).maybeSingle().then((r) => r.data ?? null),
    admin.auth.admin.getUserById(id).then(
      (r) => r.data?.user ?? null,
      () => null,
    ),
    admin
      .from("support_messages")
      .select("id", { count: "exact", head: true })
      .eq("user_id", id)
      .neq("status", "resolved")
      .then((r) => r.count ?? 0),
    admin
      .from("automation_enrollments")
      .select("id", { count: "exact", head: true })
      .eq("user_id", id)
      .eq("status", "active")
      .then((r) => r.count ?? 0),
    ctx.role === "owner"
      ? admin
          .from("automation_flows")
          .select("id, name, status")
          .neq("status", "archived")
          .order("name")
          .then((r) => r.data ?? [])
      : Promise.resolve([]),
  ]);
  const banned = authUser && "banned_until" in authUser ? (authUser as { banned_until?: string | null }).banned_until : null;

  return ok({
    profile,
    facts,
    attribution,
    auth: authUser ? { last_sign_in_at: authUser.last_sign_in_at ?? null, email_confirmed_at: authUser.email_confirmed_at ?? null, banned_until: banned ?? null, provider: authUser.app_metadata?.provider ?? null } : null,
    counts: { openSupport, activeEnrollments },
    flows,
    integrations: { revenuecatApi: opsIntegrations.revenuecatApi, email: opsIntegrations.email },
    isSelf: id === ctx.profile.id,
  });
});

async function loadProfile(id: string) {
  const { data, error } = await createAdminClient().from("profiles").select("id, email, role, status, plan, trial_scan_limit").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, "not_found", "User not found.");
  return data as { id: string; email: string; role: string; status: string; plan: string; trial_scan_limit: number };
}

async function runAction(ctx: OpsContext, id: string, body: UserAction, req: Request): Promise<Record<string, unknown>> {
  const admin = createAdminClient();
  const reason = body.reason || null;
  const now = new Date().toISOString();
  const target = { targetType: "user", targetId: id, reason };

  switch (body.action) {
    case "extend_trial": {
      const p = await loadProfile(id);
      const next = extendedTrialLimit(p.trial_scan_limit ?? 50, body.scans);
      const { error } = await admin.from("profiles").update({ trial_scan_limit: next, plan_updated_at: now, plan_updated_by: ctx.profile.id }).eq("id", id);
      if (error) throw error;
      await audit(ctx, { action: "user.extend_trial", ...target, before: { trial_scan_limit: p.trial_scan_limit }, after: { trial_scan_limit: next, added: body.scans } }, req);
      return { trial_scan_limit: next };
    }
    case "grant_comp":
    case "revoke_comp": {
      const p = await loadProfile(id);
      const grant = body.action === "grant_comp";
      if (grant && p.plan === "comp") throw new HttpError(400, "already_comp", "This user already has complimentary access.");
      if (!grant && p.plan !== "comp") throw new HttpError(400, "not_comp", "This user doesn't have complimentary access.");
      const plan = grant ? "comp" : "trial";
      const { error } = await admin.from("profiles").update({ plan, plan_updated_at: now, plan_updated_by: ctx.profile.id }).eq("id", id);
      if (error) throw error;
      // Someone who also pays keeps what they paid for.
      const after = grant ? plan : ((await reconcilePlan(admin, id, null)).after ?? plan);
      await audit(ctx, { action: `user.${body.action}`, ...target, before: { plan: p.plan }, after: { plan: after } }, req);
      return { plan: after };
    }
    case "enroll": {
      await loadProfile(id);
      const res = await enrollUser(body.flow_id, id, { reason: "manual" });
      if (!res.enrolled) throw new HttpError(400, "not_enrolled", `Couldn't enroll: ${(res.reason ?? "not allowed").replace(/_/g, " ")}.`);
      await audit(ctx, { action: "user.enroll", ...target, after: { flow_id: body.flow_id, enrollment_id: res.enrollmentId } }, req);
      return { enrollmentId: res.enrollmentId };
    }
    case "exit_enrollment": {
      const { data: e } = await admin.from("automation_enrollments").select("id, flow_id, status").eq("id", body.enrollment_id).eq("user_id", id).maybeSingle();
      if (!e) throw new HttpError(404, "not_found", "Enrollment not found for this user.");
      if (e.status !== "active") throw new HttpError(400, "not_active", "That enrollment has already ended.");
      await exitEnrollment(body.enrollment_id, reason ? `manual: ${reason}` : "manual");
      await audit(ctx, { action: "user.exit_enrollment", ...target, before: { enrollment_id: e.id, flow_id: e.flow_id, status: e.status }, after: { status: "exited" } }, req);
      return { exited: true };
    }
    case "disable":
    case "enable": {
      if (id === ctx.profile.id) throw new HttpError(400, "self", "You can't disable your own account.");
      const p = await loadProfile(id);
      const disable = body.action === "disable";
      if (disable) await assertNotLastOwner(p);
      const status = disable ? "disabled" : "active";
      const { error } = await admin.from("profiles").update({ status }).eq("id", id);
      if (error) throw error;
      // Ban at the auth level too, which revokes refresh tokens (same as the legacy admin).
      const { error: banErr } = await admin.auth.admin.updateUserById(id, { ban_duration: disable ? "876000h" : "none" });
      if (banErr) console.error("[ops] auth ban update failed", banErr.status);
      await audit(ctx, { action: `user.${body.action}`, ...target, before: { status: p.status }, after: { status } }, req);
      return { status };
    }
    case "delete": {
      if (id === ctx.profile.id) throw new HttpError(400, "self", "You can't delete your own account here.");
      const p = await loadProfile(id);
      await assertNotLastOwner(p);
      await deleteUserCompletely(id);
      if (p.email) await admin.from("approved_emails").update({ status: "revoked" }).eq("email", p.email);
      await audit(ctx, { action: "user.delete", ...target, before: { role: p.role, plan: p.plan, status: p.status }, after: { deleted: true } }, req);
      return { deleted: true };
    }
    case "set_role": {
      const r = await setOpsRole(ctx, id, body.role, req, reason);
      return { role: r.after };
    }
    case "resend_message": {
      const { data: m } = await admin.from("message_log").select("id, user_id, category, channel, subject, status").eq("id", body.message_id).eq("user_id", id).maybeSingle();
      if (!m) throw new HttpError(404, "not_found", "Message not found for this user.");
      if (ctx.role !== "owner" && m.category !== "transactional") throw new HttpError(403, "owner_only", "Staff can only resend transactional emails.");
      if (m.category === "test") throw new HttpError(400, "test_message", "Test sends can't be resent.");
      const res = await resendMessage(body.message_id);
      await audit(ctx, { action: "user.resend_message", ...target, before: { message_id: m.id, category: m.category, subject: m.subject }, after: { status: res.status, new_message_id: res.messageId ?? null, skip_reason: res.skipReason ?? null } }, req);
      if (res.status === "failed") throw new HttpError(502, "send_failed", res.error ?? "The message couldn't be sent.");
      return { result: res };
    }
    case "unsubscribe":
    case "resubscribe": {
      const optIn = body.action === "resubscribe";
      const { data: before } = await admin.from("email_preferences").select("marketing_opt_in, source").eq("user_id", id).maybeSingle();
      await loadProfile(id);
      const { error } = await admin.from("email_preferences").upsert({ user_id: id, marketing_opt_in: optIn, source: "admin", updated_at: now }, { onConflict: "user_id" });
      if (error) throw error;
      await track(id, optIn ? "email_resubscribed" : "email_unsubscribed", { by: "admin" }, { source: "admin" });
      await audit(ctx, { action: `user.${body.action}`, ...target, before: { marketing_opt_in: before?.marketing_opt_in ?? true }, after: { marketing_opt_in: optIn } }, req);
      return { marketing_opt_in: optIn };
    }
  }
}

/** User 360 actions. Owner-only except resend (transactional) and (un)subscribe. */
export const POST = handler(async (req: Request, routeCtx: Ctx) => {
  const ctx = await requireStaff();
  const id = await userId(routeCtx);
  const body = await parseJson(req, userActionSchema);
  if (!canRunAction(ctx.role, body.action)) throw new HttpError(403, "owner_only", "Only owners can do this.");
  const result = await runAction(ctx, id, body, req);
  return ok({ ok: true, action: body.action, ...result });
});
