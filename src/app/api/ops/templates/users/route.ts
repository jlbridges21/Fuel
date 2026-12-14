import { z } from "zod";
import { handler, ok, parseQuery } from "@/lib/api";
import { requireStaff } from "@/lib/ops/auth";
import { createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const schema = z.object({ q: z.string().trim().min(2).max(100) });

/** Small user search for "Preview as user…" (email or name; profile fields only). */
export const GET = handler(async (req: Request) => {
  await requireStaff();
  const { q } = parseQuery(req.url, schema);
  const term = q.replace(/[%_,()\\]/g, " ").trim();
  if (!term) return ok({ users: [] });
  const admin = createAdminClient();
  const isId = z.string().uuid().safeParse(term).success;
  const query = admin.from("profiles").select("id, email, display_name, plan").limit(10);
  const { data } = isId ? await query.eq("id", term) : await query.or(`email.ilike.%${term}%,display_name.ilike.%${term}%`).order("created_at", { ascending: false });
  return ok({ users: data ?? [] });
});
