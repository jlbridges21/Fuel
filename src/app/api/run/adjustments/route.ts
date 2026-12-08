import { z } from "zod";
import { check, handler, ok, parseQuery, requireRunUser } from "@/lib/api";
import { currentPlan } from "@/lib/run/server";

/** Concise adjustment history for the current (or a given) plan. */
export const GET = handler(async (req: Request) => {
  const { supabase } = await requireRunUser();
  const q = parseQuery(req.url, z.object({ plan: z.string().uuid().optional() }));
  const planId = q.plan ?? (await currentPlan(supabase))?.id;
  if (!planId) return ok({ adjustments: [], versions: [] });
  const [adjustments, versions] = await Promise.all([
    supabase.from("training_adjustments").select("id, trigger, classification, status, title, reason, effect, changes, rule, algorithm_version, ai_involved, plan_version_before, plan_version_after, created_at, decided_at, undone_at").eq("plan_id", planId).order("created_at", { ascending: false }).limit(100),
    supabase.from("training_plan_versions").select("version, reason, algorithm_version, created_at").eq("plan_id", planId).order("version", { ascending: false }).limit(100),
  ]);
  return ok({ adjustments: check(adjustments), versions: check(versions) });
});
