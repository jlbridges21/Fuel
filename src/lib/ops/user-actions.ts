import { z } from "zod";

/**
 * User 360 actions (POST /api/ops/users/[id]). Pure: shared by the API route,
 * the page and unit tests. Every action is confirmed in the UI and audited.
 */

const reason = z.string().trim().max(500).optional();

export const userActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("extend_trial"), scans: z.number().int().min(1).max(10000), reason }),
  z.object({ action: z.literal("grant_comp"), reason }),
  z.object({ action: z.literal("revoke_comp"), reason }),
  z.object({ action: z.literal("enroll"), flow_id: z.string().uuid(), reason }),
  z.object({ action: z.literal("exit_enrollment"), enrollment_id: z.string().uuid(), reason }),
  z.object({ action: z.literal("disable"), reason }),
  z.object({ action: z.literal("enable"), reason }),
  z.object({ action: z.literal("delete"), confirm: z.literal("DELETE"), reason }),
  z.object({ action: z.literal("set_role"), role: z.enum(["user", "staff"]), reason }),
  z.object({ action: z.literal("resend_message"), message_id: z.string().uuid(), reason }),
  z.object({ action: z.literal("unsubscribe"), reason }),
  z.object({ action: z.literal("resubscribe"), reason }),
]);

export type UserAction = z.infer<typeof userActionSchema>;
export type UserActionName = UserAction["action"];

/** Actions staff may run (everything else is Owner-only). */
export const STAFF_ACTIONS: readonly UserActionName[] = ["resend_message", "unsubscribe", "resubscribe"];

export function canRunAction(role: "owner" | "staff", action: UserActionName): boolean {
  return role === "owner" || STAFF_ACTIONS.includes(action);
}

/** New trial scan limit after extending by `scans` (capped at 10,000). */
export function extendedTrialLimit(current: number, scans: number): number {
  return Math.min(10000, Math.max(0, current) + Math.max(0, scans));
}

export const ACTION_LABEL: Record<UserActionName, string> = {
  extend_trial: "Extend trial",
  grant_comp: "Grant complimentary access",
  revoke_comp: "Revoke complimentary access",
  enroll: "Enroll in a flow",
  exit_enrollment: "Remove from flow",
  disable: "Disable account",
  enable: "Enable account",
  delete: "Delete account",
  set_role: "Change role",
  resend_message: "Resend message",
  unsubscribe: "Unsubscribe from marketing email",
  resubscribe: "Resubscribe to marketing email",
};

// ---- Users list query ------------------------------------------------------------------

export const USER_SORTS = [
  "created_at",
  "email",
  "display_name",
  "plan",
  "subscription_status",
  "scans_used",
  "scans_remaining",
  "last_active_at",
  "mrr_usd",
  "ltv_usd",
  "ai_cost_usd_total",
  "meals_logged_7d",
  "attribution_source",
] as const;
export type UserSort = (typeof USER_SORTS)[number];

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

export const usersQuerySchema = z.object({
  q: optionalText(200),
  plan: z.enum(["trial", "monthly", "annual", "comp"]).optional().or(z.literal("").transform(() => undefined)),
  subscription_status: z
    .enum(["none", "trialing", "active", "in_grace", "billing_issue", "cancelled_pending", "expired", "refunded", "paused"])
    .optional()
    .or(z.literal("").transform(() => undefined)),
  segment: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("").transform(() => undefined)),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("").transform(() => undefined)),
  source: optionalText(200),
  sort: z.enum(USER_SORTS).default("created_at"),
  dir: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  format: z.string().optional(),
});
export type UsersQuery = z.infer<typeof usersQuerySchema>;

/** "to" is inclusive in the UI; the SQL bound is exclusive (next day, UTC). */
export function signupBounds(from?: string, to?: string): { from: string | null; to: string | null } {
  const next = to ? new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000).toISOString() : null;
  return { from: from ? `${from}T00:00:00Z` : null, to: next };
}

/** Escape LIKE wildcards and the characters PostgREST's or() filter treats specially. */
export function likeTerm(q: string): string {
  return q
    .replace(/[\\%_]/g, "\\$&")
    .replace(/[,()"]/g, " ")
    .trim();
}
