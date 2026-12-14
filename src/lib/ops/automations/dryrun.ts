import "server-only";
import type { RuleGroup, UserFacts } from "../conditions";
import { checkMarketingGate } from "../messaging/send";
import { getOpsSettings } from "../state";
import { createAdminClient } from "../../supabase/server";
import type { GateAnswer } from "./engine";
import { referencedTemplateIds, type FlowGraph } from "./graph";
import { buildEvalContext } from "./runner";
import { reentryAllowed, type FlowSettings } from "./settings";
import { walkFlow, type DryRunResult } from "./walk";

/**
 * "Dry run for user…": walk a flow against one user's fresh facts without
 * sending anything. Returns the path with each decision explained.
 */
export async function dryRunForUser(flowId: string, graph: FlowGraph, settings: FlowSettings, userId: string): Promise<DryRunResult & { user: { id: string; email: string | null; timezone: string } }> {
  const admin = createAdminClient();
  const { data: rows } = await admin.rpc("user_facts_for", { p_user: userId });
  const facts = (Array.isArray(rows) ? rows[0] : rows) as UserFacts | undefined;
  if (!facts) throw Object.assign(new Error("User not found."), { code: "P0002" });
  const timezone = typeof facts.timezone === "string" && facts.timezone ? facts.timezone : "UTC";
  const now = new Date();

  const branchRules: RuleGroup[] = graph.nodes.flatMap((n) => (n.type === "branch" ? n.data.branches.map((b) => b.rule) : []));
  // Simulates entering now: no events "since entering" yet, no previous message.
  const evalCtx = await buildEvalContext(admin, branchRules, facts, userId, { enteredAt: null, enrollmentId: null, now });

  const tplIds = referencedTemplateIds(graph).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  const { data: tpls } = tplIds.length ? await admin.from("email_templates").select("id, name, category, archived").in("id", tplIds) : { data: [] };
  const templates: Record<string, { name: string; category: "marketing" | "transactional" }> = {};
  for (const t of tpls ?? []) if (!t.archived) templates[t.id] = { name: t.name, category: t.category === "transactional" ? "transactional" : "marketing" };

  const { data: segs } = await admin.from("saved_segments").select("id, name").limit(500);
  const segmentNames = Object.fromEntries((segs ?? []).map((s) => [s.id, s.name]));

  let audience: { matches: boolean; name?: string } | null = null;
  if (settings.audience_segment_id) {
    const { data, error } = await admin.rpc("ops_user_matches", { p_user: userId, p_rules: { type: "segment", segment_id: settings.audience_segment_id } });
    audience = { matches: !error && Boolean(data), name: segmentNames[settings.audience_segment_id] };
  }

  const { data: latest } = await admin.from("automation_enrollments").select("entered_at, status").eq("flow_id", flowId).eq("user_id", userId).order("entered_at", { ascending: false }).limit(1).maybeSingle();
  const reentry = reentryAllowed(settings.reentry, latest ?? null, now);

  const gates: { email?: GateAnswer; push?: GateAnswer } = {};
  if (settings.apply_caps) {
    for (const ch of ["email", "push"] as const) {
      try {
        gates[ch] = await checkMarketingGate(userId, ch, now);
      } catch {
        /* messaging not available: assume allowed */
      }
    }
  }

  const ops = await getOpsSettings();
  const result = walkFlow({
    graph,
    settings,
    evalCtx,
    timezone,
    now,
    maxDeferDays: ops.frequencyCap.maxDeferDays,
    templates,
    segmentNames,
    audience,
    reentry: reentry.allowed ? { allowed: true } : { allowed: false, reason: reentry.reason },
    disabled: facts.status === "disabled",
    gates,
  });
  return { ...result, user: { id: userId, email: typeof facts.email === "string" ? facts.email : null, timezone } };
}
