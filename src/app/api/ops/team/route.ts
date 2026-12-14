import { z } from "zod";
import { handler, HttpError, logAppError, ok, parseJson } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner } from "@/lib/ops/auth";
import { setOpsRole } from "@/lib/ops/team";
import { opsEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/server";

/** Owners and staff, plus pending invitations (owners only). */
export const GET = handler(async () => {
  await requireOwner();
  const admin = createAdminClient();
  const [{ data: members, error }, { data: invites }] = await Promise.all([
    admin.from("profiles").select("id, email, display_name, role, status, created_at").in("role", ["staff", "super_admin"]).order("created_at"),
    admin.from("approved_emails").select("email, grant_role, status, invited_at, created_at").in("grant_role", ["staff", "super_admin"]).eq("status", "approved"),
  ]);
  if (error) throw error;
  const registered = new Set((members ?? []).map((m) => m.email));
  return ok({ members: members ?? [], invitations: (invites ?? []).filter((i) => !registered.has(i.email)) });
});

const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  role: z.enum(["staff", "super_admin"]),
  sendInvite: z.boolean().default(true),
});

/** Invite by email. Existing accounts get the role right away; new people get it when they sign up. */
export const POST = handler(async (req: Request) => {
  const ctx = await requireOwner();
  const body = await parseJson(req, inviteSchema);
  const admin = createAdminClient();
  const { data: existing } = await admin.from("profiles").select("id, role").eq("email", body.email).maybeSingle();
  if (existing) {
    await setOpsRole(ctx, existing.id, body.role, req);
    return ok({ added: true, existing: true });
  }
  const { error } = await admin
    .from("approved_emails")
    .upsert({ email: body.email, grant_role: body.role, status: "approved", invited_by: ctx.profile.id, invited_at: new Date().toISOString(), note: "Admin team invite" }, { onConflict: "email" });
  if (error) throw error;
  let invited = false;
  if (body.sendInvite) {
    const { error: invErr } = await admin.auth.admin.inviteUserByEmail(body.email, { redirectTo: `${opsEnv.adminUrl}/auth/callback?next=/` });
    if (invErr) await logAppError("app", "Admin team invite email failed", { detail: { reason: invErr.message.slice(0, 120) } });
    else invited = true;
  }
  await audit(ctx, { action: "team.invite", targetType: "email", targetId: body.email, after: { role: body.role, invited } }, req);
  return ok({ added: true, existing: false, invited });
});

const patchSchema = z.object({ user_id: z.string().uuid(), role: z.enum(["user", "staff", "super_admin"]) });

/** Change a member's role (removing someone from the team sets them back to "user"). */
export const PATCH = handler(async (req: Request) => {
  const ctx = await requireOwner();
  const body = await parseJson(req, patchSchema);
  if (body.user_id === ctx.profile.id) throw new HttpError(400, "self", "You can't change your own role.");
  await setOpsRole(ctx, body.user_id, body.role, req);
  return ok({ ok: true });
});

const deleteSchema = z.object({ email: z.string().trim().toLowerCase().email() });

/** Withdraw a pending invitation. */
export const DELETE = handler(async (req: Request) => {
  const ctx = await requireOwner();
  const body = await parseJson(req, deleteSchema);
  await createAdminClient().from("approved_emails").update({ grant_role: "user" }).eq("email", body.email);
  await audit(ctx, { action: "team.invite_withdrawn", targetType: "email", targetId: body.email }, req);
  return ok({ ok: true });
});
