import { z } from "zod";
import { rangeSchema, resolveRange } from "@/lib/admin";
import { handler, ok, parseQuery, requireAdmin } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/server";

/** Searchable AI request history (metadata only). */
export const GET = handler(async (req: Request) => {
  await requireAdmin();
  const q = parseQuery(
    req.url,
    rangeSchema.extend({
      feature: z.string().max(30).optional(),
      status: z.enum(["success", "error", "blocked", "pending"]).optional(),
      user: z.string().uuid().optional(),
      model: z.string().max(80).optional(),
      page: z.coerce.number().int().min(0).max(1000).default(0),
    }),
  );
  const { start, end } = resolveRange(q);
  const admin = createAdminClient();
  let query = admin
    .from("ai_usage_logs")
    .select("id,user_id,feature,provider,model,status,input_tokens,output_tokens,cached_input_tokens,audio_seconds,image_count,estimated_cost_usd,duration_ms,error_category,created_at", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(q.page * 50, q.page * 50 + 49);
  if (start) query = query.gte("created_at", start);
  if (end) query = query.lt("created_at", end);
  if (q.feature) query = query.eq("feature", q.feature);
  if (q.status) query = query.eq("status", q.status);
  if (q.user) query = query.eq("user_id", q.user);
  if (q.model) query = query.eq("model", q.model);
  const { data, count, error } = await query;
  if (error) throw error;
  const { data: profiles } = await admin.from("profiles").select("id, email, display_name");
  const names = new Map((profiles ?? []).map((p) => [p.id, p.display_name || p.email]));
  return ok({ rows: (data ?? []).map((r) => ({ ...r, user: r.user_id ? names.get(r.user_id) ?? "Unknown" : "Deleted user" })), total: count ?? 0, page: q.page });
});
