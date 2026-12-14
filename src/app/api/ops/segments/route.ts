import { z } from "zod";
import { handler, ok, parseJson } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner, requireStaff } from "@/lib/ops/auth";
import { countSegment, sqlRuleError, validateRules } from "@/lib/ops/segments";
import { createAdminClient } from "@/lib/supabase/server";

const segmentBodySchema = z.object({
  name: z.string().trim().min(1, "Give the segment a name.").max(120),
  description: z.string().trim().max(500).nullable().optional(),
  rules: z.unknown(),
});

/** Saved segments with live member counts (staff). */
export const GET = handler(async () => {
  await requireStaff();
  const admin = createAdminClient();
  const [{ data, error }, counts] = await Promise.all([
    admin.from("saved_segments").select("id, name, description, rules, seed_key, created_by, created_at, updated_at").order("name"),
    admin.rpc("ops_saved_segment_counts"),
  ]);
  if (error) sqlRuleError(error);
  const byId = new Map(((counts.data ?? []) as Array<{ segment_id: string; member_count: number | null; error: string | null }>).map((c) => [c.segment_id, c]));
  return ok({
    segments: (data ?? []).map((s) => ({ ...s, member_count: byId.has(s.id) ? (byId.get(s.id)!.member_count === null ? null : Number(byId.get(s.id)!.member_count)) : null, count_error: byId.get(s.id)?.error ?? null })),
  });
});

/** Create a segment (owners). Audited. */
export const POST = handler(async (req: Request) => {
  const ctx = await requireOwner();
  const body = await parseJson(req, segmentBodySchema);
  const rules = validateRules(body.rules);
  const count = await countSegment(rules);
  const { data, error } = await createAdminClient()
    .from("saved_segments")
    .insert({ name: body.name, description: body.description || null, rules, created_by: ctx.profile.id })
    .select("*")
    .single();
  if (error) sqlRuleError(error);
  await audit(ctx, { action: "segment.create", targetType: "segment", targetId: data.id, after: { name: body.name, description: body.description ?? null, rules } }, req);
  return ok({ segment: data, count });
});
