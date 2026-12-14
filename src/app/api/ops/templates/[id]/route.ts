import { z } from "zod";
import { HttpError, check, handler, ok, parseJson, uuid } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner, requireStaff } from "@/lib/ops/auth";
import { templateInputSchema } from "@/lib/ops/messaging/blocks";
import { createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

async function load(id: string) {
  if (!uuid.safeParse(id).success) throw new HttpError(404, "not_found", "Template not found.");
  const { data } = await createAdminClient().from("email_templates").select("*").eq("id", id).maybeSingle();
  if (!data) throw new HttpError(404, "not_found", "Template not found.");
  return data;
}

export const GET = handler(async (_req: Request, { params }: Ctx) => {
  await requireStaff();
  const { id } = await params;
  return ok({ template: await load(id) });
});

const patchSchema = templateInputSchema.partial().extend({ archived: z.boolean().optional() });

export const PATCH = handler(async (req: Request, { params }: Ctx) => {
  const ctx = await requireOwner();
  const { id } = await params;
  const before = await load(id);
  const body = await parseJson(req, patchSchema);
  const row = check(
    await createAdminClient()
      .from("email_templates")
      .update({ ...body, updated_by: ctx.profile.id })
      .eq("id", id)
      .select("*")
      .single(),
  );
  const pick = (t: Record<string, unknown>) => ({ name: t.name, category: t.category, subject: t.subject, preheader: t.preheader, archived: t.archived, blocks: t.blocks });
  await audit(ctx, { action: body.archived === true ? "template.archive" : body.archived === false ? "template.restore" : "template.update", targetType: "email_template", targetId: id, before: pick(before), after: pick(row) }, req);
  return ok({ template: row });
});

/** Templates are archived, never hard-deleted (message_log keeps referencing them). */
export const DELETE = handler(async (req: Request, { params }: Ctx) => {
  const ctx = await requireOwner();
  const { id } = await params;
  const before = await load(id);
  check(await createAdminClient().from("email_templates").update({ archived: true, updated_by: ctx.profile.id }).eq("id", id).select("id").single());
  await audit(ctx, { action: "template.archive", targetType: "email_template", targetId: id, before: { name: before.name, archived: before.archived }, after: { archived: true } }, req);
  return ok({ ok: true });
});
