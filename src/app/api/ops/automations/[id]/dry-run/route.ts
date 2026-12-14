import { z } from "zod";
import { handler, HttpError, ok, parseJson, uuid } from "@/lib/api";
import { requireOwner } from "@/lib/ops/auth";
import { dryRunForUser } from "@/lib/ops/automations/dryrun";
import { parseGraph } from "@/lib/ops/automations/graph";
import { idParam, loadFlow } from "@/lib/ops/automations/service";
import { parseSettings } from "@/lib/ops/automations/settings";
import { createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Walk the flow for one user against their current facts. Sends nothing (Owner). */
export const POST = handler(async (req: Request, ctx: Ctx) => {
  await requireOwner();
  const id = idParam((await ctx.params).id);
  const body = await parseJson(req, z.object({ user_id: uuid, source: z.enum(["draft", "published"]).default("draft") }));
  const admin = createAdminClient();
  const flow = await loadFlow(admin, id);
  let graphRaw: unknown = flow.graph;
  let settingsRaw: unknown = flow.settings;
  if (body.source === "published") {
    if (!flow.published_version_id) throw new HttpError(409, "unpublished", "This flow hasn't been published yet.");
    const { data } = await admin.from("automation_flow_versions").select("graph, settings").eq("id", flow.published_version_id).maybeSingle();
    graphRaw = data?.graph;
    settingsRaw = data?.settings;
  }
  const graph = parseGraph(graphRaw);
  if (!graph) throw new HttpError(400, "invalid_flow", "The flow couldn't be read. Save it again and retry.");
  const result = await dryRunForUser(id, graph, parseSettings(settingsRaw), body.user_id);
  return ok(result);
});
