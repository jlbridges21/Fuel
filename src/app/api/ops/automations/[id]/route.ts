import { z } from "zod";
import { handler, HttpError, ok, parseJson } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner, requireStaff } from "@/lib/ops/auth";
import { EMPTY_GRAPH, flowGraphSchema, parseGraph } from "@/lib/ops/automations/graph";
import { idParam, loadFlow, pgError, referenceSets } from "@/lib/ops/automations/service";
import { flowSettingsSchema, parseSettings } from "@/lib/ops/automations/settings";
import { validateFlow } from "@/lib/ops/automations/validate";
import { createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** One flow for the builder: draft, versions, live node counts, problems and pickers. */
export const GET = handler(async (_req: Request, ctx: Ctx) => {
  await requireStaff();
  const id = idParam((await ctx.params).id);
  const admin = createAdminClient();
  const flow = await loadFlow(admin, id);
  const [versions, stats, refs] = await Promise.all([
    admin.from("automation_flow_versions").select("id, version, graph, settings, published_at, published_by").eq("flow_id", id).order("version", { ascending: false }).limit(30),
    admin.rpc("ops_automation_flow_stats", { p_flow: id }),
    referenceSets(admin),
  ]);
  pgError(versions.error);
  const publishers = [...new Set((versions.data ?? []).map((v) => v.published_by).filter(Boolean))] as string[];
  const { data: people } = publishers.length ? await admin.from("profiles").select("id, email").in("id", publishers) : { data: [] };
  const emailOf = new Map((people ?? []).map((p) => [p.id as string, p.email as string]));
  const published = (versions.data ?? []).find((v) => v.id === flow.published_version_id) ?? null;
  return ok({
    // Normalised so the builder always gets a well-formed graph + settings.
    flow: { ...flow, graph: parseGraph(flow.graph) ?? EMPTY_GRAPH, settings: parseSettings(flow.settings) },
    published: published ? { id: published.id, version: published.version, published_at: published.published_at } : null,
    unpublished_changes: published ? JSON.stringify(published.graph) !== JSON.stringify(flow.graph) || JSON.stringify(published.settings) !== JSON.stringify(flow.settings) : true,
    versions: (versions.data ?? []).map((v) => ({ ...v, graph: parseGraph(v.graph) ?? EMPTY_GRAPH, settings: parseSettings(v.settings), published_by_email: v.published_by ? (emailOf.get(v.published_by) ?? null) : null })),
    stats: stats.data ?? { waiting: {}, passed: {}, outcomes: [], branches: [], totals: {} },
    problems: validateFlow(flow.graph, flow.settings, { templateIds: refs.templateIds, segmentIds: refs.segmentIds }),
    templates: refs.templates,
    segments: refs.segments,
  });
});

const patchSchema = z.object({
  name: z.string().trim().min(1, "Give the flow a name.").max(120).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  graph: flowGraphSchema.optional(),
  settings: flowSettingsSchema.optional(),
});

/** Save the draft (Owner). Published versions are untouched until Publish. Audited. */
export const PATCH = handler(async (req: Request, ctx: Ctx) => {
  const opsCtx = await requireOwner();
  const id = idParam((await ctx.params).id);
  const body = await parseJson(req, patchSchema, 500_000);
  const admin = createAdminClient();
  const before = await loadFlow(admin, id);
  const update: Record<string, unknown> = { updated_by: opsCtx.profile.id };
  if (body.name !== undefined) update.name = body.name;
  if (body.description !== undefined) update.description = body.description || null;
  if (body.graph !== undefined) update.graph = body.graph;
  if (body.settings !== undefined) update.settings = body.settings;
  const { data, error } = await admin.from("automation_flows").update(update).eq("id", id).select("id, name, description, status, updated_at").single();
  pgError(error);
  const nodes = (g: unknown) => ((g as { nodes?: unknown[] })?.nodes ?? []).length;
  await audit(
    opsCtx,
    {
      action: "automation.save_draft",
      targetType: "automation_flow",
      targetId: id,
      before: { name: before.name, description: before.description, nodes: nodes(before.graph), settings: before.settings },
      after: { name: data!.name, description: data!.description, nodes: nodes(body.graph ?? before.graph), settings: body.settings ?? before.settings },
    },
    req,
  );
  return ok({ flow: data });
});

/** Delete a flow that was never published (Owner). Published flows are archived instead. Audited. */
export const DELETE = handler(async (req: Request, ctx: Ctx) => {
  const opsCtx = await requireOwner();
  const id = idParam((await ctx.params).id);
  const admin = createAdminClient();
  const flow = await loadFlow(admin, id);
  const { count } = await admin.from("automation_flow_versions").select("id", { count: "exact", head: true }).eq("flow_id", id);
  if (flow.published_version_id || (count ?? 0) > 0) throw new HttpError(409, "published", "This flow has been published, so it can't be deleted. Archive it instead.");
  const { error } = await admin.from("automation_flows").delete().eq("id", id);
  pgError(error);
  await audit(opsCtx, { action: "automation.delete", targetType: "automation_flow", targetId: id, before: { name: flow.name, status: flow.status } }, req);
  return ok({ deleted: true });
});
