import { z } from "zod";
import { handler, ok, parseQuery } from "@/lib/api";
import { requireStaff } from "@/lib/ops/auth";
import { idParam, type IdRouteContext } from "@/lib/ops/params";
import { createAdminClient } from "@/lib/supabase/server";

const query = z.object({ page: z.coerce.number().int().min(1).max(10000).default(1), limit: z.coerce.number().int().min(1).max(200).default(50) });

/** Every email/push logged for one user (message_log), newest first, with flow/broadcast names. */
export const GET = handler(async (req: Request, routeCtx: IdRouteContext) => {
  await requireStaff();
  const id = await idParam(routeCtx, "user id");
  const q = parseQuery(req.url, query);
  const admin = createAdminClient();
  const { data, count, error } = await admin
    .from("message_log")
    .select("id, channel, category, subject, status, skip_reason, error, flow_id, broadcast_id, template_id, created_at, sent_at, delivered_at, opened_at, clicked_at, bounced_at, complained_at", { count: "exact" })
    .eq("user_id", id)
    .order("created_at", { ascending: false })
    .range((q.page - 1) * q.limit, q.page * q.limit - 1);
  if (error) throw error;
  const rows = data ?? [];
  const flowIds = [...new Set(rows.map((r) => r.flow_id).filter(Boolean))] as string[];
  const bcIds = [...new Set(rows.map((r) => r.broadcast_id).filter(Boolean))] as string[];
  const [flows, bcs] = await Promise.all([
    flowIds.length ? admin.from("automation_flows").select("id, name").in("id", flowIds) : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    bcIds.length ? admin.from("broadcasts").select("id, name").in("id", bcIds) : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
  ]);
  const flowName = new Map((flows.data ?? []).map((f) => [f.id, f.name]));
  const bcName = new Map((bcs.data ?? []).map((b) => [b.id, b.name]));
  const { data: pref } = await admin.from("email_preferences").select("marketing_opt_in, source, updated_at").eq("user_id", id).maybeSingle();
  return ok({
    messages: rows.map((r) => ({ ...r, flow_name: r.flow_id ? (flowName.get(r.flow_id) ?? null) : null, broadcast_name: r.broadcast_id ? (bcName.get(r.broadcast_id) ?? null) : null })),
    total: count ?? 0,
    page: q.page,
    limit: q.limit,
    preferences: pref ?? { marketing_opt_in: true, source: null, updated_at: null },
  });
});
