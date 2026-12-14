import { z } from "zod";
import { HttpError, check, handler, ok, parseJson } from "@/lib/api";
import { withAudit } from "@/lib/ops/audit";
import { requireOwner } from "@/lib/ops/auth";
import { matchStoredEvent } from "@/lib/ops/billing/apply";
import { createAdminClient } from "@/lib/supabase/server";

const body = z
  .object({
    event_id: z.string().min(1).max(200),
    user_id: z.string().uuid().optional(),
    /** Convenience for the Billing page: look the user up by email. */
    email: z.string().email().max(320).optional(),
    reason: z.string().max(500).optional(),
  })
  .refine((b) => b.user_id || b.email, "Give a user id or email.");

/** Owner: attach an unmatched RevenueCat event to a user and apply it. Audited. */
export const POST = handler(async (req: Request) => {
  const ctx = await requireOwner();
  const b = await parseJson(req, body, 4_000);
  let userId = b.user_id ?? null;
  if (!userId && b.email) {
    const row = check(await createAdminClient().from("profiles").select("id").eq("email", b.email.trim().toLowerCase()).maybeSingle()) as { id: string } | null;
    if (!row) throw new HttpError(404, "not_found", "No user has that email.");
    userId = row.id;
  }
  const uid = userId as string;
  const result = await withAudit(ctx, req, { action: "billing.match_event", targetType: "revenuecat_event", targetId: b.event_id, reason: b.reason ?? null }, async () => {
    const r = await matchStoredEvent(b.event_id, uid);
    return { result: r.result, before: r.before, after: { user_id: uid, matched: true, status: r.result.status, error: r.result.error ?? null } };
  });
  return ok(result);
});
