import { z } from "zod";
import { handler, HttpError, ok, parseJson } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner } from "@/lib/ops/auth";
import { idParam, loadFlow, pgError } from "@/lib/ops/automations/service";
import { createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Activate / pause / archive (Owner). Activating needs a published version.
 * Pausing freezes everyone where they are; archiving exits active enrollments. Audited.
 */
export const POST = handler(async (req: Request, ctx: Ctx) => {
  const opsCtx = await requireOwner();
  const id = idParam((await ctx.params).id);
  const { status, reason } = await parseJson(req, z.object({ status: z.enum(["active", "paused", "archived"]), reason: z.string().trim().max(500).optional() }));
  const admin = createAdminClient();
  const flow = await loadFlow(admin, id);
  if (status === "active" && !flow.published_version_id) throw new HttpError(409, "unpublished", "Publish the flow before activating it.");
  if (status === flow.status) return ok({ status });
  pgError((await admin.from("automation_flows").update({ status, updated_by: opsCtx.profile.id }).eq("id", id)).error);
  let exited = 0;
  if (status === "archived") {
    const { data, error } = await admin
      .from("automation_enrollments")
      .update({ status: "exited", exit_reason: "flow_archived", completed_at: new Date().toISOString(), next_run_at: null, waiting_for: null })
      .eq("flow_id", id)
      .eq("status", "active")
      .select("id");
    pgError(error);
    exited = data?.length ?? 0;
  }
  await audit(opsCtx, { action: `automation.${status === "active" ? "activate" : status === "paused" ? "pause" : "archive"}`, targetType: "automation_flow", targetId: id, before: { status: flow.status }, after: { status, exited }, reason: reason ?? null }, req);
  return ok({ status, exited });
});
