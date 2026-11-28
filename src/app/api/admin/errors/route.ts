import { z } from "zod";
import { handler, ok, parseQuery, requireAdmin } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/server";

export const GET = handler(async (req: Request) => {
  await requireAdmin();
  const { category } = parseQuery(req.url, z.object({ category: z.enum(["ai", "nutrition_db", "upload", "notification", "cleanup", "app"]).optional() }));
  let q = createAdminClient().from("app_error_logs").select("id, category, message, request_id, user_id, detail, created_at").order("created_at", { ascending: false }).limit(200);
  if (category) q = q.eq("category", category);
  const { data, error } = await q;
  if (error) throw error;
  const counts: Record<string, number> = {};
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
  for (const e of data ?? []) if (e.created_at >= weekAgo) counts[e.category] = (counts[e.category] ?? 0) + 1;
  return ok({ errors: data, last7Days: counts });
});
