import "server-only";
import { headers } from "next/headers";
import { HttpError, requireUser, type AuthContext } from "../api";

/**
 * Admin platform roles. Owner = profiles.role 'super_admin' (the founders);
 * Staff = 'staff' (support + read-only analytics, never billing, automations,
 * exports or settings).
 */
export type OpsRole = "owner" | "staff";

export interface OpsContext extends AuthContext {
  role: OpsRole;
}

export function opsRoleOf(profileRole: string | null | undefined): OpsRole | null {
  if (profileRole === "super_admin") return "owner";
  if (profileRole === "staff") return "staff";
  return null;
}

/** Any admin-platform member (Owner or Staff). Throws 401/403 otherwise. */
export async function requireStaff(): Promise<OpsContext> {
  const ctx = await requireUser();
  const role = opsRoleOf(ctx.profile.role);
  if (!role) throw new HttpError(403, "forbidden", "Admin access required.");
  return { ...ctx, role };
}

/** Owners only. */
export async function requireOwner(): Promise<OpsContext> {
  const ctx = await requireStaff();
  if (ctx.role !== "owner") throw new HttpError(403, "owner_only", "Only owners can do this.");
  return ctx;
}

export type OpsViewer =
  | { status: "signed_out" }
  | { status: "forbidden"; email: string }
  | { status: "ok"; ctx: OpsContext };

/** For server components/layouts: who is looking, without throwing. */
export async function getOpsViewer(): Promise<OpsViewer> {
  try {
    const ctx = await requireStaff();
    return { status: "ok", ctx };
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) return { status: "signed_out" };
    if (e instanceof HttpError) {
      try {
        const { profile } = await requireUser();
        return { status: "forbidden", email: profile.email };
      } catch {
        return { status: "signed_out" };
      }
    }
    throw e;
  }
}

/** Best-effort client IP for the audit log. */
export async function requestIp(req?: Request): Promise<string | null> {
  const h = req?.headers ?? (await headers());
  const fwd = h.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim().slice(0, 100);
  return h.get("x-real-ip")?.slice(0, 100) ?? null;
}
