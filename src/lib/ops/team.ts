import "server-only";
import { HttpError } from "../api";
import { createAdminClient } from "../supabase/server";
import { audit } from "./audit";
import type { OpsContext } from "./auth";

export type ProfileRole = "user" | "staff" | "super_admin";

/** Active owners (super_admin) right now. */
export async function activeOwnerCount(): Promise<number> {
  const { count, error } = await createAdminClient().from("profiles").select("id", { count: "exact", head: true }).eq("role", "super_admin").eq("status", "active");
  if (error) throw new HttpError(500, "lookup_failed", "Couldn't check the owners list.");
  return count ?? 0;
}

/**
 * Throws if removing owner access from `target` (demote, disable, delete) would
 * leave the platform without an active owner.
 */
export async function assertNotLastOwner(target: { role: string; status?: string }): Promise<void> {
  if (target.role !== "super_admin" || (target.status && target.status !== "active")) return;
  if ((await activeOwnerCount()) <= 1) throw new HttpError(400, "last_owner", "This is the last owner. Make someone else an owner first.");
}

/**
 * Change a user's admin role. Owner only. You can't change your own role, and
 * the last active owner can't be demoted. Audited as "user.set_role".
 */
export async function setOpsRole(ctx: OpsContext, userId: string, role: ProfileRole, req?: Request, reason?: string | null): Promise<{ before: ProfileRole; after: ProfileRole }> {
  if (ctx.role !== "owner") throw new HttpError(403, "owner_only", "Only owners can change roles.");
  if (userId === ctx.profile.id) throw new HttpError(400, "self", "You can't change your own role.");
  const admin = createAdminClient();
  const { data: target, error } = await admin.from("profiles").select("id, email, role, status").eq("id", userId).maybeSingle();
  if (error) throw new HttpError(500, "lookup_failed", "Couldn't load that user.");
  if (!target) throw new HttpError(404, "not_found", "User not found.");
  const before = target.role as ProfileRole;
  if (before === role) return { before, after: role };
  if (before === "super_admin") await assertNotLastOwner(target);
  const { error: upErr } = await admin.from("profiles").update({ role }).eq("id", userId);
  if (upErr) throw new HttpError(500, "update_failed", "Couldn't change the role.");
  await audit(ctx, { action: "user.set_role", targetType: "user", targetId: userId, before: { role: before }, after: { role }, reason: reason ?? null }, req);
  return { before, after: role };
}
