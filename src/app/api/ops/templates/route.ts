import { check, handler, ok, parseJson } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner, requireStaff } from "@/lib/ops/auth";
import { templateInputSchema } from "@/lib/ops/messaging/blocks";
import { createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** Template list (Staff can read; the page itself is Owner-only). */
export const GET = handler(async (req: Request) => {
  await requireStaff();
  const includeArchived = new URL(req.url).searchParams.get("archived") === "1";
  const admin = createAdminClient();
  let q = admin.from("email_templates").select("id, name, category, subject, preheader, archived, seed_key, updated_at, created_at").order("updated_at", { ascending: false }).limit(500);
  if (!includeArchived) q = q.eq("archived", false);
  const templates = check(await q) ?? [];
  // Which flows reference each template (flows are few; graphs are small JSON).
  const { data: flows } = await admin.from("automation_flows").select("id, name, status, graph").neq("status", "archived").limit(500);
  const usage = new Map<string, Array<{ id: string; name: string; status: string }>>();
  for (const f of flows ?? []) {
    const g = JSON.stringify(f.graph ?? {});
    for (const t of templates) if (g.includes(t.id as string)) usage.set(t.id as string, [...(usage.get(t.id as string) ?? []), { id: f.id as string, name: f.name as string, status: f.status as string }]);
  }
  return ok({ templates: templates.map((t) => ({ ...t, flows: usage.get(t.id as string) ?? [] })) });
});

export const POST = handler(async (req: Request) => {
  const ctx = await requireOwner();
  const body = await parseJson(req, templateInputSchema);
  const row = check(
    await createAdminClient()
      .from("email_templates")
      .insert({ ...body, preheader: body.preheader ?? null, created_by: ctx.profile.id, updated_by: ctx.profile.id })
      .select("*")
      .single(),
  );
  await audit(ctx, { action: "template.create", targetType: "email_template", targetId: row.id, after: { name: row.name, category: row.category, subject: row.subject } }, req);
  return ok({ template: row }, { status: 201 });
});
