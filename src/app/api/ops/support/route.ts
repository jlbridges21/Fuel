import { z } from "zod";
import { handler, ok, parseQuery } from "@/lib/api";
import { requireStaff } from "@/lib/ops/auth";
import { repliesFor, type SupportMessageRow } from "@/lib/ops/support";
import { createAdminClient } from "@/lib/supabase/server";

const query = z.object({
  status: z.enum(["open", "unread", "read", "resolved", "all"]).default("open"),
  category: z
    .enum(["question", "bug", "idea", "other"])
    .optional()
    .or(z.literal("").transform(() => undefined)),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** Support inbox (staff + owners): messages newest first, with the sender and reply counts. */
export const GET = handler(async (req: Request) => {
  await requireStaff();
  const q = parseQuery(req.url, query);
  const admin = createAdminClient();
  let s = admin.from("support_messages").select("id, user_id, category, body, page, status, created_at, read_at, resolved_at", { count: "exact" });
  if (q.status === "open") s = s.neq("status", "resolved");
  else if (q.status !== "all") s = s.eq("status", q.status);
  if (q.category) s = s.eq("category", q.category);
  const { data, count, error } = await s.order("created_at", { ascending: false }).range((q.page - 1) * q.limit, q.page * q.limit - 1);
  if (error) throw error;
  const rows = (data ?? []) as SupportMessageRow[];
  const ids = [...new Set(rows.map((r) => r.user_id))];
  const [people, replies, counts] = await Promise.all([
    ids.length ? admin.from("profiles").select("id, email, display_name, plan").in("id", ids) : Promise.resolve({ data: [] as Array<{ id: string; email: string; display_name: string | null; plan: string }> }),
    repliesFor(rows.map((r) => r.id)),
    Promise.all(
      (["unread", "read", "resolved"] as const).map((st) =>
        admin
          .from("support_messages")
          .select("id", { count: "exact", head: true })
          .eq("status", st)
          .then((r) => [st, r.count ?? 0] as const),
      ),
    ),
  ]);
  const who = new Map((people.data ?? []).map((p) => [p.id, p]));
  return ok({
    messages: rows.map((r) => {
      const p = who.get(r.user_id);
      const rs = replies.get(r.id) ?? [];
      return { ...r, user: p ? { id: p.id, email: p.email, name: p.display_name, plan: p.plan } : null, reply_count: rs.length, last_reply_at: rs.at(-1)?.created_at ?? null };
    }),
    total: count ?? 0,
    page: q.page,
    limit: q.limit,
    counts: Object.fromEntries(counts),
  });
});
