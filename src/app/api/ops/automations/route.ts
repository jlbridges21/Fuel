import { z } from "zod";
import { handler, ok, parseJson, parseQuery } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner, requireStaff } from "@/lib/ops/auth";
import { describeTrigger } from "@/lib/ops/automations/describe";
import { findTrigger, parseGraph, type FlowGraph } from "@/lib/ops/automations/graph";
import { FLOW_COLUMNS, pgError, type FlowRow } from "@/lib/ops/automations/service";
import { DEFAULT_SETTINGS } from "@/lib/ops/automations/settings";
import { opsRangeSchema, resolveOpsRange } from "@/lib/ops/range";
import { createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Flows with counts. Readable by staff (Email & push stats use it); the
 * Automations pages themselves are Owner-only.
 */
export const GET = handler(async (req: Request) => {
  await requireStaff();
  const q = parseQuery(req.url, opsRangeSchema);
  const range = resolveOpsRange(q);
  const admin = createAdminClient();
  const { data: flows, error } = await admin.from("automation_flows").select(FLOW_COLUMNS).order("created_at", { ascending: true }).limit(500);
  pgError(error);
  const rows = (flows ?? []) as FlowRow[];
  const versionIds = rows.map((f) => f.published_version_id).filter((v): v is string => !!v);
  const [versions, stats, segs] = await Promise.all([
    versionIds.length ? admin.from("automation_flow_versions").select("id, version, published_at, graph, settings").in("id", versionIds) : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    admin.rpc("ops_automation_list_stats", { p_start: range.start, p_end: range.end }),
    admin.from("saved_segments").select("id, name").limit(1000),
  ]);
  const vById = new Map((versions.data ?? []).map((v) => [v.id as string, v]));
  const sById = new Map(((stats.data ?? []) as Array<Record<string, unknown>>).map((s) => [s.flow_id as string, s]));
  const segmentNames = Object.fromEntries((segs.data ?? []).map((s) => [s.id as string, s.name as string]));

  return ok({
    range: { start: range.start, end: range.end, label: range.label },
    flows: rows.map((f) => {
      const v = f.published_version_id ? vById.get(f.published_version_id) : undefined;
      const graph = parseGraph(v?.graph ?? f.graph);
      const trigger = graph ? findTrigger(graph) : null;
      const s = sById.get(f.id) ?? {};
      return {
        id: f.id,
        name: f.name,
        description: f.description,
        status: f.status,
        seed_key: f.seed_key,
        updated_at: f.updated_at,
        trigger_summary: trigger ? describeTrigger(trigger.data, { segments: segmentNames }) : "No trigger yet",
        published: v ? { id: v.id, version: v.version, published_at: v.published_at } : null,
        unpublished_changes: v ? JSON.stringify(v.graph) !== JSON.stringify(f.graph) || JSON.stringify(v.settings) !== JSON.stringify(f.settings) : true,
        active: Number(s.active ?? 0),
        entered: Number(s.entered ?? 0),
        goal_met: Number(s.goal_met ?? 0),
        entered_total: Number(s.entered_total ?? 0),
        goal_met_total: Number(s.goal_met_total ?? 0),
        messages_sent: Number(s.messages_sent ?? 0),
      };
    }),
  });
});

const STARTER: FlowGraph = {
  nodes: [
    { id: "trigger", type: "trigger", position: { x: 260, y: 0 }, data: { kind: "signed_up" } },
    { id: "exit", type: "exit", position: { x: 260, y: 200 }, data: {} },
  ],
  edges: [{ id: "e_trigger_out", source: "trigger", sourceHandle: "out", target: "exit" }],
};

/** New draft flow (Owner). Audited. */
export const POST = handler(async (req: Request) => {
  const ctx = await requireOwner();
  const body = await parseJson(req, z.object({ name: z.string().trim().min(1, "Give the flow a name.").max(120), description: z.string().trim().max(1000).nullable().optional() }));
  const { data, error } = await createAdminClient()
    .from("automation_flows")
    .insert({ name: body.name, description: body.description || null, status: "draft", graph: STARTER, settings: DEFAULT_SETTINGS, created_by: ctx.profile.id, updated_by: ctx.profile.id })
    .select("id, name, status")
    .single();
  pgError(error);
  await audit(ctx, { action: "automation.create", targetType: "automation_flow", targetId: data!.id, after: { name: body.name } }, req);
  return ok({ flow: data }, { status: 201 });
});
