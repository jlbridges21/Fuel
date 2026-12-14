import { z } from "zod";
import { handler, ok, parseQuery } from "@/lib/api";
import { requireStaff } from "@/lib/ops/auth";
import { likeTerm } from "@/lib/ops/user-actions";
import { createAdminClient } from "@/lib/supabase/server";

const query = z.object({ q: z.string().trim().max(200).default("") });

/** ⌘K search: up to 10 users by email or name (staff). */
export const GET = handler(async (req: Request) => {
  await requireStaff();
  const { q } = parseQuery(req.url, query);
  const term = likeTerm(q);
  if (term.length < 2) return ok({ users: [] });
  const { data, error } = await createAdminClient()
    .from("profiles")
    .select("id, email, display_name, plan")
    .or(`email.ilike.%${term}%,display_name.ilike.%${term}%`)
    .order("created_at", { ascending: false })
    .limit(10);
  if (error) throw error;
  return ok({ users: data ?? [] });
});
