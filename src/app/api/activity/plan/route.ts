import { z } from "zod";
import { check, handler, ok, parseJson, requireUser } from "@/lib/api";
import { isoDateStr } from "@/lib/validation";

/** Daily workout check-in (rest / workout / not sure) or dismissal. */
export const PUT = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const b = await parseJson(req, z.object({ date: isoDateStr, plan: z.enum(["rest", "workout", "unsure"]).nullable().optional(), dismissed: z.boolean().optional() }));
  const row: Record<string, unknown> = { user_id: profile.id, local_date: b.date, updated_at: new Date().toISOString() };
  if (b.plan !== undefined) row.plan = b.plan;
  if (b.dismissed !== undefined) row.dismissed = b.dismissed;
  check(await supabase.from("daily_activity_plans").upsert(row, { onConflict: "user_id,local_date" }));
  return ok({ saved: true });
});
