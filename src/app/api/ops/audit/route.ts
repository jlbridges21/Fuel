import { z } from "zod";
import { handler, ok, parseQuery } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner } from "@/lib/ops/auth";
import { csvResponse, wantsCsv } from "@/lib/ops/http";
import { createAdminClient } from "@/lib/supabase/server";

const query = z.object({
  q: z.string().max(100).optional(),
  actor: z.string().uuid().optional(),
  action: z.string().max(100).optional(),
  target_type: z.string().max(50).optional(),
  target_id: z.string().max(200).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  format: z.string().optional(),
});

const COLUMNS = "id, created_at, actor_id, actor_email, actor_role, action, target_type, target_id, reason, ip, before, after";

/** Audit log (owners). ?format=csv exports every matching row (audited). */
export const GET = handler(async (req: Request) => {
  const ctx = await requireOwner();
  const q = parseQuery(req.url, query);
  const build = () => {
    let s = createAdminClient().from("admin_audit_log").select(COLUMNS, { count: "exact" }).order("created_at", { ascending: false });
    if (q.actor) s = s.eq("actor_id", q.actor);
    if (q.action) s = s.ilike("action", `${q.action.replace(/[%_\\]/g, "\\$&")}%`);
    if (q.target_type) s = s.eq("target_type", q.target_type);
    if (q.target_id) s = s.eq("target_id", q.target_id);
    if (q.from) s = s.gte("created_at", `${q.from}T00:00:00Z`);
    if (q.to) s = s.lt("created_at", new Date(new Date(`${q.to}T00:00:00Z`).getTime() + 86_400_000).toISOString());
    if (q.q) {
      const t = q.q.replace(/[%_\\,()]/g, " ").trim();
      if (t) s = s.or(`actor_email.ilike.%${t}%,action.ilike.%${t}%,target_id.ilike.%${t}%,reason.ilike.%${t}%`);
    }
    return s;
  };

  if (wantsCsv(req)) {
    const rows: Record<string, unknown>[] = [];
    for (let from = 0; from < 100_000; from += 1000) {
      const { data, error } = await build().range(from, from + 999);
      if (error) throw error;
      rows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    await audit(ctx, { action: "export.audit_log", targetType: "export", after: { rows: rows.length } }, req);
    return csvResponse(
      "audit-log",
      ["time", "actor", "role", "action", "target_type", "target_id", "reason", "ip", "before", "after"],
      rows.map((r) => [r.created_at, r.actor_email, r.actor_role, r.action, r.target_type, r.target_id, r.reason, r.ip, JSON.stringify(r.before ?? null), JSON.stringify(r.after ?? null)]),
    );
  }

  const from = (q.page - 1) * q.limit;
  const { data, count, error } = await build().range(from, from + q.limit - 1);
  if (error) throw error;
  return ok({ rows: data ?? [], total: count ?? 0, page: q.page, limit: q.limit });
});
