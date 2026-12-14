import { z } from "zod";
import { handler, ok, parseJson } from "@/lib/api";
import { requireOwner } from "@/lib/ops/auth";
import { idParam, loadFlow, validateWithRefs } from "@/lib/ops/automations/service";
import { createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Validate an (unsaved) graph + settings against live templates/segments. Read-only. */
export const POST = handler(async (req: Request, ctx: Ctx) => {
  await requireOwner();
  const id = idParam((await ctx.params).id);
  const body = await parseJson(req, z.object({ graph: z.unknown().optional(), settings: z.unknown().optional() }), 500_000);
  const admin = createAdminClient();
  const flow = body.graph === undefined || body.settings === undefined ? await loadFlow(admin, id) : null;
  const problems = await validateWithRefs(admin, body.graph ?? flow!.graph, body.settings ?? flow!.settings);
  return ok({ problems });
});
