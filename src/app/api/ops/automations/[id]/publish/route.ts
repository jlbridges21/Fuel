import { handler, HttpError, ok } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner } from "@/lib/ops/auth";
import { idParam, loadFlow, pgError, validateWithRefs } from "@/lib/ops/automations/service";
import { createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Publish the draft as a new immutable version (Owner). Running enrollments
 * stay on the version they started with. 400 + problems if invalid. Audited.
 */
export const POST = handler(async (req: Request, ctx: Ctx) => {
  const opsCtx = await requireOwner();
  const id = idParam((await ctx.params).id);
  const admin = createAdminClient();
  const flow = await loadFlow(admin, id);
  if (flow.status === "archived") throw new HttpError(409, "archived", "Unarchive this flow before publishing.");
  const problems = await validateWithRefs(admin, flow.graph, flow.settings);
  if (problems.length) {
    return ok({ error: `Fix ${problems.length} problem${problems.length === 1 ? "" : "s"} before publishing.`, code: "invalid_flow", problems }, { status: 400 });
  }
  const { data: last } = await admin.from("automation_flow_versions").select("version").eq("flow_id", id).order("version", { ascending: false }).limit(1).maybeSingle();
  const version = Number(last?.version ?? 0) + 1;
  const { data: row, error } = await admin
    .from("automation_flow_versions")
    .insert({ flow_id: id, version, graph: flow.graph, settings: flow.settings, published_by: opsCtx.profile.id })
    .select("id, version, published_at")
    .single();
  if (error?.code === "23505") throw new HttpError(409, "conflict", "Someone else just published this flow. Refresh and try again.");
  pgError(error);
  const update: Record<string, unknown> = { published_version_id: row!.id, updated_by: opsCtx.profile.id };
  // A brand-new flow becomes "paused" once it has a version, ready to activate.
  if (flow.status === "draft") update.status = "paused";
  pgError((await admin.from("automation_flows").update(update).eq("id", id)).error);
  await audit(opsCtx, { action: "automation.publish", targetType: "automation_flow", targetId: id, before: { published_version_id: flow.published_version_id }, after: { version, version_id: row!.id } }, req);
  return ok({ version: row, status: update.status ?? flow.status });
});
