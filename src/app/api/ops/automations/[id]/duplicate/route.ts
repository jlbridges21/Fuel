import { handler, ok } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner } from "@/lib/ops/auth";
import { idParam, loadFlow, pgError } from "@/lib/ops/automations/service";
import { createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Copy a flow's draft into a new draft flow (Owner). Audited. */
export const POST = handler(async (req: Request, ctx: Ctx) => {
  const opsCtx = await requireOwner();
  const id = idParam((await ctx.params).id);
  const admin = createAdminClient();
  const src = await loadFlow(admin, id);
  const name = `Copy of ${src.name}`.slice(0, 120);
  const { data, error } = await admin
    .from("automation_flows")
    .insert({ name, description: src.description, status: "draft", graph: src.graph, settings: src.settings, created_by: opsCtx.profile.id, updated_by: opsCtx.profile.id })
    .select("id, name, status")
    .single();
  pgError(error);
  await audit(opsCtx, { action: "automation.duplicate", targetType: "automation_flow", targetId: data!.id, after: { from: id, name } }, req);
  return ok({ flow: data }, { status: 201 });
});
