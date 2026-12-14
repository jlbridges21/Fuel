import { z } from "zod";
import { handler, ok, parseJson } from "@/lib/api";
import { requireStaff } from "@/lib/ops/auth";
import { countSegment, segmentMembers, validateRules } from "@/lib/ops/segments";

const schema = z.object({ rules: z.unknown() });

/** Live count + first 50 members for unsaved rules (staff; read-only). */
export const POST = handler(async (req: Request) => {
  await requireStaff();
  const { rules: raw } = await parseJson(req, schema);
  const rules = validateRules(raw);
  const [count, members] = await Promise.all([countSegment(rules), segmentMembers(rules, 50, 0)]);
  return ok({
    count,
    users: members.map((m) => ({
      user_id: m.user_id,
      email: m.email,
      display_name: m.display_name,
      plan: m.plan,
      subscription_status: m.subscription_status ?? null,
      scans_used: m.scans_used ?? 0,
      created_at: m.created_at,
      last_active_at: m.last_active_at ?? null,
    })),
  });
});
