import { z } from "zod";
import { check, handler, HttpError, ok } from "@/lib/api";
import { getFunnel } from "@/lib/ops/metrics";
import { buildFunnel } from "@/lib/ops/metrics/math";
import { exportCsv, metricsRequest } from "@/lib/ops/metrics/request";
import { createAdminClient } from "@/lib/supabase/server";

/** Funnel for sign-ups in the range. ?source=<first-touch source>&segment=<saved segment id>&format=csv */
export const GET = handler(async (req: Request) => {
  const { ctx, q, range, csv } = await metricsRequest(req, { source: z.string().max(200).optional() });
  let segmentRules: unknown = null;
  let segmentName: string | null = null;
  if (q.segment) {
    const seg = check(await createAdminClient().from("saved_segments").select("name, rules").eq("id", q.segment).maybeSingle());
    if (!seg) throw new HttpError(404, "not_found", "That segment no longer exists.");
    segmentRules = seg.rules;
    segmentName = seg.name;
  }
  const funnel = await getFunnel(range, { source: q.source || null, segmentRules });
  if (csv) {
    const strict = buildFunnel(funnel.steps, { inOrder: true, includeInstall: funnel.installTracked });
    const any = buildFunnel(funnel.steps, { inOrder: false, includeInstall: funnel.installTracked });
    return exportCsv(
      ctx,
      req,
      "funnel",
      range,
      ["step", "users_in_order", "step_rate_in_order", "overall_rate_in_order", "users_any_order", "median_seconds_from_previous"],
      strict.map((s, i) => [s.label, s.count, s.stepRate, s.overallRate, any[i]?.count, s.medianSeconds]),
    );
  }
  return ok({ ...funnel, segmentName, source: q.source ?? null });
});
