import { z } from "zod";
import { handler, HttpError, ok, parseJson } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner, requireStaff } from "@/lib/ops/auth";
import { csvResponse, wantsCsv } from "@/lib/ops/http";
import { idParam, type IdRouteContext } from "@/lib/ops/params";
import { countSegment, getSegment, segmentMembers, sqlRuleError, validateRules } from "@/lib/ops/segments";
import { createAdminClient } from "@/lib/supabase/server";

const patchSchema = z.object({
  name: z.string().trim().min(1, "Give the segment a name.").max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  rules: z.unknown().optional(),
});

const CSV_COLUMNS = ["user_id", "email", "display_name", "plan", "subscription_status", "scans_used", "scans_remaining", "created_at", "last_active_at", "mrr_usd", "ltv_usd", "attribution_source", "email_marketing_opt_in", "push_enabled"] as const;

async function load(id: string) {
  const seg = await getSegment(id);
  if (!seg) throw new HttpError(404, "not_found", "Segment not found.");
  return seg;
}

/** One segment with its live count. ?format=csv exports every member (owners, audited). */
export const GET = handler(async (req: Request, routeCtx: IdRouteContext) => {
  const ctx = await requireStaff();
  const id = await idParam(routeCtx, "segment id");
  const seg = await load(id);
  if (wantsCsv(req)) {
    if (ctx.role !== "owner") throw new HttpError(403, "owner_only", "Only owners can export.");
    const rows: unknown[][] = [];
    for (let offset = 0; offset < 500_000; offset += 1000) {
      const page = await segmentMembers(seg.rules, 1000, offset);
      for (const m of page) rows.push(CSV_COLUMNS.map((c) => m[c] ?? null));
      if (page.length < 1000) break;
    }
    await audit(ctx, { action: "export.segment", targetType: "segment", targetId: id, after: { name: seg.name, rows: rows.length } }, req);
    return csvResponse(`segment-${seg.name.toLowerCase()}-${new Date().toISOString().slice(0, 10)}`, [...CSV_COLUMNS], rows);
  }
  let count: number | null = null;
  let countError: string | null = null;
  try {
    count = await countSegment(seg.rules);
  } catch (e) {
    countError = e instanceof Error ? e.message : "Couldn't count members.";
  }
  return ok({ segment: seg, count, countError });
});

/** Update name/description/rules (owners). Audited with before/after. */
export const PATCH = handler(async (req: Request, routeCtx: IdRouteContext) => {
  const ctx = await requireOwner();
  const id = await idParam(routeCtx, "segment id");
  const before = await load(id);
  const body = await parseJson(req, patchSchema);
  const patch: Record<string, unknown> = {};
  if (body.name !== undefined) patch.name = body.name;
  if (body.description !== undefined) patch.description = body.description || null;
  if (body.rules !== undefined) {
    const rules = validateRules(body.rules);
    if (JSON.stringify(rules).includes(id)) throw new HttpError(400, "invalid_rules", "A segment can't include itself.");
    await countSegment(rules);
    patch.rules = rules;
  }
  if (!Object.keys(patch).length) return ok({ segment: before });
  const { data, error } = await createAdminClient().from("saved_segments").update(patch).eq("id", id).select("*").single();
  if (error) sqlRuleError(error);
  await audit(ctx, { action: "segment.update", targetType: "segment", targetId: id, before: { name: before.name, description: before.description, rules: before.rules }, after: patch }, req);
  return ok({ segment: data });
});

/** Delete (owners). Refused while another segment or an automation flow refers to it. Audited. */
export const DELETE = handler(async (req: Request, routeCtx: IdRouteContext) => {
  const ctx = await requireOwner();
  const id = await idParam(routeCtx, "segment id");
  const before = await load(id);
  const admin = createAdminClient();
  const { data: segs } = await admin.from("saved_segments").select("id, name, rules").neq("id", id);
  const usedBy = (segs ?? []).filter((s) => JSON.stringify(s.rules).includes(id)).map((s) => s.name as string);
  if (usedBy.length) throw new HttpError(409, "in_use", `Used by segment "${usedBy[0]}". Remove it there first.`);
  const { data: flows } = await admin.from("automation_flows").select("name, graph, settings").neq("status", "archived");
  const flowUse = (flows ?? []).find((f) => JSON.stringify([f.graph, f.settings]).includes(id));
  if (flowUse) throw new HttpError(409, "in_use", `Used by automation "${flowUse.name}". Remove it there first.`);
  const { data: bc } = await admin.from("broadcasts").select("name").eq("segment_id", id).in("status", ["draft", "scheduled", "sending"]).limit(1);
  if (bc?.length) throw new HttpError(409, "in_use", `Used by broadcast "${bc[0].name}". Change or cancel it first.`);
  const { error } = await admin.from("saved_segments").delete().eq("id", id);
  if (error) sqlRuleError(error);
  await audit(ctx, { action: "segment.delete", targetType: "segment", targetId: id, before: { name: before.name, description: before.description, rules: before.rules, seed_key: before.seed_key } }, req);
  return ok({ deleted: true });
});
