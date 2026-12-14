import { z } from "zod";
import { check, handler, ok, parseQuery } from "@/lib/api";
import { opsEnv, opsIntegrations } from "@/lib/env";
import { requireStaff } from "@/lib/ops/auth";
import { addFunnel, emptyFunnel, type Funnel } from "@/lib/ops/messaging/stats";
import { opsRangeSchema, resolveOpsRange } from "@/lib/ops/range";
import { getState } from "@/lib/ops/state";
import { createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const schema = opsRangeSchema.extend({ flow: z.string().uuid().optional() });

type StatRow = { kind: "total" | "flow" | "broadcast"; ref_id: string | null; channel: "email" | "push" } & Partial<Record<keyof Funnel, number>>;

function totalsOf(rows: StatRow[]) {
  const out = { email: emptyFunnel(), push: emptyFunnel() };
  for (const r of rows) if (r.kind === "total") out[r.channel] = addFunnel(out[r.channel], r);
  return out;
}

/** Email & push dashboard numbers for the range (Staff). Counts only. */
export const GET = handler(async (req: Request) => {
  await requireStaff();
  const q = parseQuery(req.url, schema);
  const range = resolveOpsRange(q);
  const admin = createAdminClient();
  const args = { p_start: range.start, p_end: range.end };

  const [cur, prev, goals, nodes, branches, flowsRes, webhookRun] = await Promise.all([
    admin.rpc("ops_message_stats", args),
    range.prevStart && range.prevEnd ? admin.rpc("ops_message_stats", { p_start: range.prevStart, p_end: range.prevEnd }) : Promise.resolve({ data: null, error: null }),
    admin.rpc("ops_flow_goal_stats", args),
    admin.rpc("ops_flow_node_stats", { ...args, p_flow: q.flow ?? null }),
    admin.rpc("ops_flow_branch_stats", { ...args, p_flow: q.flow ?? null }),
    admin.from("automation_flows").select("id, name, status").neq("status", "archived").order("name"),
    getState<Record<string, unknown>>("run:resend_webhook"),
  ]);
  const rows = (check(cur) ?? []) as StatRow[];
  const prevRows = (prev.data ?? null) as StatRow[] | null;

  const flowMap = new Map<string, { id: string; name: string; status: string; funnel: Funnel; enrolled: number; goalMet: number; active: number }>();
  for (const f of (flowsRes.data ?? []) as Array<{ id: string; name: string; status: string }>) {
    flowMap.set(f.id, { ...f, funnel: emptyFunnel(), enrolled: 0, goalMet: 0, active: 0 });
  }
  for (const r of rows) {
    if (r.kind !== "flow" || !r.ref_id) continue;
    const f = flowMap.get(r.ref_id) ?? { id: r.ref_id, name: "Deleted flow", status: "archived", funnel: emptyFunnel(), enrolled: 0, goalMet: 0, active: 0 };
    f.funnel = addFunnel(f.funnel, r);
    flowMap.set(r.ref_id, f);
  }
  for (const g of (goals.data ?? []) as Array<{ flow_id: string; enrolled: number; goal_met: number; active: number }>) {
    const f = flowMap.get(g.flow_id);
    if (!f) continue;
    f.enrolled = Number(g.enrolled);
    f.goalMet = Number(g.goal_met);
    f.active = Number(g.active);
  }

  const bcRows = rows.filter((r) => r.kind === "broadcast" && r.ref_id);
  const { data: bcs } = await admin
    .from("broadcasts")
    .select("id, name, status, channel, recipients_count, sent_count, scheduled_at, sent_at")
    .or(`scheduled_at.gte.${range.start},sent_at.gte.${range.start}${bcRows.length ? `,id.in.(${bcRows.map((r) => r.ref_id).join(",")})` : ""}`)
    .order("scheduled_at", { ascending: false })
    .limit(200);
  const broadcasts = ((bcs ?? []) as Array<{ id: string; name: string; status: string; channel: string; recipients_count: number | null; sent_count: number; scheduled_at: string | null; sent_at: string | null }>).map((b) => ({
    ...b,
    funnel: bcRows.filter((r) => r.ref_id === b.id).reduce((acc, r) => addFunnel(acc, r), emptyFunnel()),
  }));

  const nameOf = (id: string) => flowMap.get(id)?.name ?? "Deleted flow";
  return ok({
    range,
    config: {
      email: opsIntegrations.email,
      emailWebhook: opsIntegrations.emailWebhook,
      postalAddress: Boolean(opsEnv.companyPostalAddress),
      push: opsIntegrations.push,
      lastWebhookAt: (webhookRun?.last_ok_at as string | undefined) ?? null,
    },
    totals: totalsOf(rows),
    prevTotals: prevRows ? totalsOf(prevRows) : null,
    flows: [...flowMap.values()].map((f) => ({ ...f, conversionRate: f.enrolled ? f.goalMet / f.enrolled : null })),
    broadcasts,
    nodes: ((nodes.data ?? []) as Array<Record<string, unknown>>).map((n) => ({ ...n, flow_name: nameOf(n.flow_id as string) })),
    branches: ((branches.data ?? []) as Array<{ flow_id: string; node_id: string; branch: string; entered: number; goal_met: number }>).map((b) => ({
      ...b,
      flow_name: nameOf(b.flow_id),
      entered: Number(b.entered),
      goal_met: Number(b.goal_met),
      conversionRate: Number(b.entered) ? Number(b.goal_met) / Number(b.entered) : null,
    })),
  });
});
