import { z } from "zod";
import { deleteUserCompletely } from "@/lib/account";
import { handler, HttpError, logAppError, ok, parseJson, requireAdmin } from "@/lib/api";
import { serverEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/server";

/** User & invitation management. Exposes account metadata only. */
export const GET = handler(async () => {
  await requireAdmin();
  const admin = createAdminClient();
  const [{ data: profiles }, { data: approved }, authList] = await Promise.all([
    admin.from("profiles").select("id, email, display_name, role, status, created_at, onboarding_completed"),
    admin.from("approved_emails").select("*").order("created_at", { ascending: false }),
    admin.auth.admin.listUsers({ perPage: 200 }),
  ]);
  const authById = new Map((authList.data?.users ?? []).map((u) => [u.id, u]));
  const users = (profiles ?? []).map((p) => {
    const a = authById.get(p.id);
    return { ...p, last_sign_in_at: a?.last_sign_in_at ?? null, email_confirmed: Boolean(a?.email_confirmed_at) };
  });
  const registered = new Set(users.map((u) => u.email));
  return ok({
    users,
    invitations: (approved ?? []).map((a) => ({ ...a, registered: registered.has(a.email) })),
  });
});

const postSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  role: z.enum(["user", "super_admin"]).default("user"),
  sendInvite: z.boolean().default(false),
  note: z.string().max(200).optional(),
});

/** Approve an email (and optionally send a Supabase invitation email). */
export const POST = handler(async (req: Request) => {
  const { profile } = await requireAdmin();
  const body = await parseJson(req, postSchema);
  const admin = createAdminClient();
  const { error } = await admin.from("approved_emails").upsert(
    { email: body.email, grant_role: body.role, status: "approved", invited_by: profile.id, invited_at: new Date().toISOString(), note: body.note ?? null },
    { onConflict: "email" },
  );
  if (error) throw error;
  let invited = false;
  if (body.sendInvite) {
    const { error: invErr } = await admin.auth.admin.inviteUserByEmail(body.email, {
      redirectTo: `${serverEnv.appUrl}/auth/callback?next=/reset-password`,
    });
    if (invErr) {
      await logAppError("app", "Invite email failed", { detail: { reason: invErr.message.slice(0, 120) } });
      return ok({ approved: true, invited: false, warning: "Approved, but the invitation email couldn't be sent. They can sign up directly at the sign-up page." });
    }
    invited = true;
  }
  return ok({ approved: true, invited });
});

const patchSchema = z.object({
  user_id: z.string().uuid(),
  action: z.enum(["disable", "enable", "make_admin", "make_user"]),
});

export const PATCH = handler(async (req: Request) => {
  const { profile } = await requireAdmin();
  const body = await parseJson(req, patchSchema);
  if (body.user_id === profile.id) throw new HttpError(400, "self", "You can't change your own account here.");
  const admin = createAdminClient();
  if (body.action === "disable" || body.action === "enable") {
    const disable = body.action === "disable";
    await admin.from("profiles").update({ status: disable ? "disabled" : "active" }).eq("id", body.user_id);
    // Ban at the auth level too, which revokes refresh tokens.
    await admin.auth.admin.updateUserById(body.user_id, { ban_duration: disable ? "876000h" : "none" });
  } else {
    await admin.from("profiles").update({ role: body.action === "make_admin" ? "super_admin" : "user" }).eq("id", body.user_id);
  }
  return ok({ ok: true });
});

const deleteSchema = z.union([z.object({ user_id: z.string().uuid(), confirm: z.literal("DELETE") }), z.object({ email: z.string().email() })]);

/** Remove a user completely (with confirmation) or revoke a pending approval. */
export const DELETE = handler(async (req: Request) => {
  const { profile } = await requireAdmin();
  const body = await parseJson(req, deleteSchema);
  const admin = createAdminClient();
  if ("email" in body) {
    await admin.from("approved_emails").update({ status: "revoked" }).eq("email", body.email.toLowerCase());
    return ok({ revoked: true });
  }
  if (body.user_id === profile.id) throw new HttpError(400, "self", "You can't delete your own admin account.");
  const { data: target } = await admin.from("profiles").select("email").eq("id", body.user_id).maybeSingle();
  await deleteUserCompletely(body.user_id);
  if (target?.email) await admin.from("approved_emails").update({ status: "revoked" }).eq("email", target.email);
  return ok({ deleted: true });
});
