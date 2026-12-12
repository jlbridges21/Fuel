import { z } from "zod";
import { handler, ok, parseJson, requireAdmin } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/server";

/** Early-access requests from the marketing site (admins only). */
export const GET = handler(async () => {
  await requireAdmin();
  const admin = createAdminClient();
  const [{ data: requests, error }, { data: profiles }] = await Promise.all([
    admin.from("early_access_requests").select("*").order("created_at", { ascending: false }).limit(2000),
    admin.from("profiles").select("email"),
  ]);
  if (error) throw error;
  const registered = new Set((profiles ?? []).map((p) => p.email as string));
  return ok({ requests: (requests ?? []).map((r) => ({ ...r, has_account: registered.has(r.email) })) });
});

const patchSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["new", "contacted", "invited", "joined", "removed"]).optional(),
  admin_note: z.string().max(500).nullable().optional(),
});

export const PATCH = handler(async (req: Request) => {
  await requireAdmin();
  const { id, ...update } = await parseJson(req, patchSchema);
  const { error } = await createAdminClient().from("early_access_requests").update(update).eq("id", id);
  if (error) throw error;
  return ok({ ok: true });
});
